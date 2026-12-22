/**
 * In-memory GitHub with real Git semantics (`docs/testing.md` §9.3), following what spike S1
 * measured. `fetch` plugs into the client in unit tests; e2e tests forward `page.route` to it.
 */

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const EMPTY_TREE = 'empty'

export interface FakeResponse {
  readonly status: number
  readonly headers: Record<string, string>
  readonly body: string | Uint8Array
}

export interface FakeRequest {
  readonly method: string
  /** Path with query, without the origin. */
  readonly path: string
  readonly headers: Record<string, string>
  readonly body: string | null
}

export interface FakeFault {
  readonly method?: string
  /** Matched against the path after `/repos/<owner>/<repo>`. */
  readonly path?: RegExp
  /** How many matching requests are affected. Default 1. */
  readonly times?: number
  /** Matching requests to let through first. Default 0. */
  readonly skip?: number
  /** Runs before the request is handled, e.g. to push from "another device". */
  readonly before?: () => void | Promise<void>
  readonly respond?: FakeResponse | 'network-error'
  /** The server handles the request, but the client never sees the answer. */
  readonly loseResponse?: boolean
}

interface FakeCommit {
  readonly sha: string
  readonly tree: string
  readonly parents: readonly string[]
  readonly message: string
  readonly date: string
}

type Files = ReadonlyMap<string, string>

export interface FakeGitHubOptions {
  readonly owner?: string
  readonly repo?: string
  readonly branch?: string
  readonly token?: string
}

async function sha1Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', Uint8Array.from(bytes)))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

function gitObjectSha(type: 'blob' | 'tree' | 'commit', body: Uint8Array): Promise<string> {
  return sha1Hex(concat([encoder.encode(`${type} ${body.byteLength}\0`), body]))
}

function hexToBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16))
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
}

export class FakeGitHub {
  readonly owner: string
  readonly repo: string
  readonly defaultBranch: string
  token: string
  canPush = true
  /** The token may only read, while `permissions.push` still describes the user (real behaviour). */
  readOnlyToken = false
  /** Recursive tree requests answer `truncated: true` with only the first entries. */
  truncateTrees = false
  /** Extra delay per request in ms, e.g. a seeded random function. */
  latency: (() => number) | null = null
  rateLimitRemaining = 5000
  readonly requests: FakeRequest[] = []

  private readonly blobs = new Map<string, Uint8Array>()
  /** Tree SHA to its direct entries. */
  private readonly trees = new Map<
    string,
    Array<{ name: string; type: 'blob' | 'tree'; sha: string }>
  >()
  private readonly commits = new Map<string, FakeCommit>()
  private readonly refs = new Map<string, string>()
  private readonly faults: Array<{ fault: FakeFault; seen: number }> = []
  private clock = Date.parse('2026-12-22T00:00:00Z')

  constructor(options: FakeGitHubOptions = {}) {
    this.owner = options.owner ?? 'owner'
    this.repo = options.repo ?? 'notes'
    this.defaultBranch = options.branch ?? 'main'
    this.token = options.token ?? 'test-token'
  }

  // --- Test helpers -------------------------------------------------------------------------

  addFault(fault: FakeFault): void {
    this.faults.push({ fault, seen: 0 })
  }

  head(branch = this.defaultBranch): string | null {
    return this.refs.get(branch) ?? null
  }

  commit(sha: string): FakeCommit {
    const commit = this.commits.get(sha)
    if (!commit) throw new Error(`No commit ${sha}`)
    return commit
  }

  /** Commits from the branch tip to the first one. */
  history(branch = this.defaultBranch): FakeCommit[] {
    const out: FakeCommit[] = []
    for (let sha = this.head(branch); sha; sha = this.commit(sha).parents[0] ?? null) {
      out.push(this.commit(sha))
    }
    return out
  }

  /** Path to blob SHA at the branch tip. */
  fileShas(branch = this.defaultBranch): Map<string, string> {
    const head = this.head(branch)
    return head ? this.flatten(this.commit(head).tree) : new Map()
  }

  /** Path to UTF-8 text at the branch tip. */
  files(branch = this.defaultBranch): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [path, sha] of this.fileShas(branch)) out[path] = decoder.decode(this.blobs.get(sha))
    return out
  }

  fileBytes(path: string): Uint8Array | null {
    const sha = this.fileShas().get(path)
    return sha ? (this.blobs.get(sha) ?? null) : null
  }

  /** Commits directly, like another device or an edit on github.com. `null` deletes a file. */
  async commitFiles(
    changes: Record<string, string | Uint8Array | null>,
    message = 'remote edit',
    branch = this.defaultBranch,
  ): Promise<string> {
    const files = new Map(this.fileShas(branch))
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) files.delete(path)
      else files.set(path, await this.putBlob(content))
    }
    const parent = this.head(branch)
    const sha = await this.putCommit(await this.putTree(files), parent ? [parent] : [], message)
    this.refs.set(branch, sha)
    return sha
  }

  // --- Object store -------------------------------------------------------------------------

  private async putBlob(content: string | Uint8Array): Promise<string> {
    const bytes = typeof content === 'string' ? encoder.encode(content) : Uint8Array.from(content)
    const sha = await gitObjectSha('blob', bytes)
    this.blobs.set(sha, bytes)
    return sha
  }

  private async putTree(files: Files): Promise<string> {
    const direct = new Map<string, string>()
    const nested = new Map<string, Map<string, string>>()
    for (const [path, sha] of files) {
      const slash = path.indexOf('/')
      if (slash === -1) direct.set(path, sha)
      else {
        const name = path.slice(0, slash)
        const inner = nested.get(name) ?? new Map<string, string>()
        inner.set(path.slice(slash + 1), sha)
        nested.set(name, inner)
      }
    }
    const entries: Array<{ name: string; type: 'blob' | 'tree'; sha: string }> = []
    for (const [name, sha] of direct) entries.push({ name, type: 'blob', sha })
    for (const [name, inner] of nested) {
      entries.push({ name, type: 'tree', sha: await this.putTree(inner) })
    }
    // Git compares directory names as if they ended with a slash.
    const key = (e: { name: string; type: string }) => (e.type === 'tree' ? `${e.name}/` : e.name)
    entries.sort((a, b) => (key(a) < key(b) ? -1 : 1))
    const body = concat(
      entries.flatMap((e) => [
        encoder.encode(`${e.type === 'tree' ? '40000' : '100644'} ${e.name}\0`),
        hexToBytes(e.sha),
      ]),
    )
    const sha = await gitObjectSha('tree', body)
    this.trees.set(sha, entries)
    return sha
  }

  private async putCommit(
    tree: string,
    parents: readonly string[],
    message: string,
  ): Promise<string> {
    this.clock += 1000
    const seconds = Math.floor(this.clock / 1000)
    const who = `Fake <fake@example.com> ${seconds} +0000`
    const text = [
      `tree ${tree}`,
      ...parents.map((p) => `parent ${p}`),
      `author ${who}`,
      `committer ${who}`,
      '',
      message,
    ].join('\n')
    const sha = await gitObjectSha('commit', encoder.encode(text))
    const date = new Date(this.clock).toISOString()
    this.commits.set(sha, { sha, tree, parents: [...parents], message, date })
    return sha
  }

  private flatten(tree: string, prefix = ''): Map<string, string> {
    const out = new Map<string, string>()
    if (tree === EMPTY_TREE) return out
    for (const entry of this.trees.get(tree) ?? []) {
      if (entry.type === 'blob') out.set(prefix + entry.name, entry.sha)
      else {
        for (const [p, s] of this.flatten(entry.sha, `${prefix}${entry.name}/`)) out.set(p, s)
      }
    }
    return out
  }

  private isAncestor(ancestor: string, sha: string): boolean {
    const queue = [sha]
    const seen = new Set<string>()
    while (queue.length > 0) {
      const next = queue.pop()!
      if (next === ancestor) return true
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(...(this.commits.get(next)?.parents ?? []))
    }
    return false
  }

  // --- HTTP ---------------------------------------------------------------------------------

  /** Drop-in `fetch` for the client under test. */
  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input))
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const headers: Record<string, string> = {}
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value
    })
    const result = await this.handle({
      method: init?.method ?? 'GET',
      path: url.pathname + url.search,
      headers,
      body: typeof init?.body === 'string' ? init.body : null,
    })
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (result === 'network-error') throw new TypeError('Failed to fetch')
    const empty = result.status === 304 || result.status === 204
    const body = typeof result.body === 'string' ? result.body : Uint8Array.from(result.body)
    return new Response(empty ? null : body, { status: result.status, headers: result.headers })
  }

  async handle(request: FakeRequest): Promise<FakeResponse | 'network-error'> {
    this.requests.push(request)
    const delay = this.latency?.() ?? 0
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))

    const path = request.path.replace(`/repos/${this.owner}/${this.repo}`, '')
    let lost = false
    for (const entry of [...this.faults]) {
      const { fault } = entry
      if (fault.method && fault.method !== request.method) continue
      if (fault.path && !fault.path.test(path)) continue
      entry.seen += 1
      const skip = fault.skip ?? 0
      if (entry.seen <= skip) continue
      if (entry.seen >= skip + (fault.times ?? 1)) this.faults.splice(this.faults.indexOf(entry), 1)
      await fault.before?.()
      if (fault.respond) return fault.respond
      if (fault.loseResponse) lost = true
    }
    const response = await this.route(request)
    return lost ? 'network-error' : response
  }

  private json(status: number, data: unknown, headers: Record<string, string> = {}): FakeResponse {
    if (status !== 304) this.rateLimitRemaining -= 1
    return {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-ratelimit-limit': '5000',
        'x-ratelimit-remaining': String(this.rateLimitRemaining),
        'x-ratelimit-reset': String(Math.floor(this.clock / 1000) + 3600),
        ...headers,
      },
      body: JSON.stringify(data),
    }
  }

  private error(status: number, message: string): FakeResponse {
    return this.json(status, { message, status: String(status) })
  }

  private async route(request: FakeRequest): Promise<FakeResponse> {
    const { method } = request
    const url = new URL(request.path, 'https://api.github.com')
    if (request.headers['authorization'] !== `Bearer ${this.token}`) {
      return this.error(401, 'Bad credentials')
    }
    const prefix = `/repos/${this.owner}/${this.repo}`
    if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) {
      return this.error(404, 'Not Found')
    }
    const path = decodeURIComponent(url.pathname.slice(prefix.length))
    // Tests build these bodies through the client, whose types already describe them.
    const body = (request.body ? JSON.parse(request.body) : {}) as Record<string, unknown>
    if (method !== 'GET' && (!this.canPush || this.readOnlyToken)) {
      return this.error(403, 'Resource not accessible by personal access token')
    }

    if (path === '' && method === 'GET') {
      return this.json(200, {
        name: this.repo,
        full_name: `${this.owner}/${this.repo}`,
        private: true,
        default_branch: this.defaultBranch,
        permissions: { admin: false, push: this.canPush, pull: true },
      })
    }
    if (path.startsWith('/contents/') && method === 'PUT') {
      return this.putContents(path.slice('/contents/'.length), body)
    }
    if (path.startsWith('/git/') && this.refs.size === 0) {
      return this.error(409, 'Git Repository is empty.')
    }
    if (path === '/commits' && method === 'GET') return this.listCommits(url.searchParams)

    let match = /^\/git\/ref\/heads\/(.+)$/.exec(path)
    if (match && method === 'GET') return this.getRef(match[1]!, request.headers['if-none-match'])
    match = /^\/git\/refs\/heads\/(.+)$/.exec(path)
    if (match && method === 'PATCH') return this.updateRef(match[1]!, body)
    match = /^\/git\/commits\/([0-9a-f]{40})$/.exec(path)
    if (match && method === 'GET') {
      const commit = this.commits.get(match[1]!)
      return commit ? this.json(200, this.commitJson(commit)) : this.error(404, 'Not Found')
    }
    if (path === '/git/commits' && method === 'POST') return this.createCommit(body)
    match = /^\/git\/trees\/([0-9a-f]{40})$/.exec(path)
    if (match && method === 'GET') {
      return this.getTree(match[1]!, url.searchParams.get('recursive') === '1')
    }
    if (path === '/git/trees' && method === 'POST') return this.createTree(body)
    match = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(path)
    if (match && method === 'GET') return this.getBlob(match[1]!, request.headers['accept'] ?? '')
    if (path === '/git/blobs' && method === 'POST') {
      const content = String(body['content'])
      const sha = await this.putBlob(body['encoding'] === 'base64' ? fromBase64(content) : content)
      return this.json(201, { sha })
    }
    return this.error(404, 'Not Found')
  }

  private commitJson(commit: FakeCommit) {
    return {
      sha: commit.sha,
      tree: { sha: commit.tree },
      parents: commit.parents.map((sha) => ({ sha })),
      message: commit.message,
    }
  }

  private getRef(branch: string, ifNoneMatch: string | undefined): FakeResponse {
    const sha = this.refs.get(branch)
    if (!sha) return this.error(404, 'Not Found')
    const etag = `"${sha}"`
    if (ifNoneMatch === etag) return this.json(304, null, { etag })
    return this.json(
      200,
      { ref: `refs/heads/${branch}`, object: { type: 'commit', sha } },
      { etag },
    )
  }

  private updateRef(branch: string, body: Record<string, unknown>): FakeResponse {
    const sha = String(body['sha'])
    const current = this.refs.get(branch)
    if (!current || !this.commits.has(sha)) return this.error(422, 'Object does not exist')
    if (body['force'] === true) throw new Error('Force push is forbidden (AGENTS.md rule 6).')
    if (!this.isAncestor(current, sha)) return this.error(422, 'Update is not a fast forward')
    this.refs.set(branch, sha)
    return this.json(200, { ref: `refs/heads/${branch}`, object: { type: 'commit', sha } })
  }

  private async createCommit(body: Record<string, unknown>): Promise<FakeResponse> {
    const tree = String(body['tree'])
    if (!this.trees.has(tree)) return this.error(422, 'Tree SHA does not exist')
    const parents = (body['parents'] as string[] | undefined) ?? []
    const sha = await this.putCommit(tree, parents, String(body['message']))
    return this.json(201, this.commitJson(this.commit(sha)))
  }

  private getTree(sha: string, recursive: boolean): FakeResponse {
    const tree = this.trees.has(sha) ? sha : this.commits.get(sha)?.tree
    if (!tree) return this.error(404, 'Not Found')
    if (!recursive) {
      return this.json(200, {
        sha: tree,
        truncated: false,
        tree: this.trees.get(tree)!.map((e) => ({
          path: e.name,
          mode: e.type === 'tree' ? '040000' : '100644',
          type: e.type,
          sha: e.sha,
        })),
      })
    }
    const all = [...this.flatten(tree)].map(([path, blob]) => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: blob,
      size: this.blobs.get(blob)!.byteLength,
    }))
    return this.json(200, {
      sha: tree,
      truncated: this.truncateTrees,
      tree: this.truncateTrees ? all.slice(0, 2) : all,
    })
  }

  private async createTree(body: Record<string, unknown>): Promise<FakeResponse> {
    const base = body['base_tree']
    if (typeof base === 'string' && !this.trees.has(base) && !this.commits.has(base)) {
      return this.error(404, 'Not Found')
    }
    const files =
      typeof base === 'string'
        ? this.flatten(this.commits.get(base)?.tree ?? base)
        : new Map<string, string>()
    const entries = body['tree'] as Array<{ path: string; sha?: string | null; content?: string }>
    for (const entry of entries) {
      if (entry.path.startsWith('/') || entry.path.length === 0) {
        return this.error(422, 'tree.path contains a malformed path component')
      }
      if (entry.content !== undefined) {
        files.set(entry.path, await this.putBlob(entry.content))
      } else if (entry.sha === null) {
        if (!files.delete(entry.path)) return this.error(422, 'GitRPC::BadObjectState')
      } else if (entry.sha !== undefined && this.blobs.has(entry.sha)) {
        files.set(entry.path, entry.sha)
      } else {
        return this.error(422, `tree.sha ${entry.sha ?? ''} is not a valid blob`)
      }
    }
    return this.json(201, { sha: await this.putTree(files) })
  }

  private getBlob(sha: string, accept: string): FakeResponse {
    const bytes = this.blobs.get(sha)
    if (!bytes) return this.error(404, 'Not Found')
    if (accept.includes('raw')) {
      const { headers } = this.json(200, null)
      return {
        status: 200,
        headers: { ...headers, 'content-type': 'application/octet-stream' },
        body: bytes,
      }
    }
    return this.json(200, { sha, encoding: 'base64', content: toBase64(bytes) })
  }

  private async putContents(path: string, body: Record<string, unknown>): Promise<FakeResponse> {
    const branch = typeof body['branch'] === 'string' ? body['branch'] : this.defaultBranch
    if (this.refs.size > 0 && !this.refs.has(branch)) {
      return this.error(404, `Branch ${branch} not found`)
    }
    if (this.fileShas(branch).has(path) && body['sha'] === undefined) {
      return this.error(422, 'Invalid request.\n\n"sha" wasn\'t supplied.')
    }
    const sha = await this.commitFiles(
      { [path]: fromBase64(String(body['content'])) },
      String(body['message']),
      branch,
    )
    return this.json(201, { content: { path }, commit: { sha } })
  }

  private listCommits(params: URLSearchParams): FakeResponse {
    const path = params.get('path')
    const under = (tree: string) =>
      JSON.stringify(
        [...this.flatten(tree)].filter(([p]) => p === path || p.startsWith(`${path}/`)),
      )
    const commits = this.history(params.get('sha') ?? this.defaultBranch).filter((commit) => {
      if (!path) return true
      const parent = commit.parents[0]
      return under(commit.tree) !== (parent ? under(this.commit(parent).tree) : '[]')
    })
    return this.json(
      200,
      commits.slice(0, Number(params.get('per_page') ?? 30)).map((c) => ({
        sha: c.sha,
        commit: { message: c.message, committer: { date: c.date } },
      })),
    )
  }
}
