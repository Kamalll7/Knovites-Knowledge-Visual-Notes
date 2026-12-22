import { bytesToBase64 } from '@/sync/git-blob'

const API_BASE = 'https://api.github.com'
const API_VERSION = '2022-11-28'

export interface RepoRef {
  readonly owner: string
  readonly repo: string
}

export type GitHubErrorKind =
  /** Token wrong, expired, or revoked (401). */
  | 'auth'
  /** Token valid but not allowed to do this (403), e.g. no write access or a protected branch. */
  | 'forbidden'
  | 'not-found'
  /** Repository without commits: the Git Data API answers 409 (spike S1). */
  | 'empty-repo'
  | 'not-fast-forward'
  | 'rate-limit'
  | 'server'
  | 'network'
  | 'invalid'

/** Never carries the token, request headers, or note content (`AGENTS.md` rule 6). */
export class GitHubError extends Error {
  readonly kind: GitHubErrorKind
  readonly status: number | null
  /** Epoch ms from which a retry makes sense (`rate-limit` only). */
  readonly retryAt: number | null

  constructor(
    kind: GitHubErrorKind,
    message: string,
    status: number | null = null,
    retryAt: number | null = null,
  ) {
    super(message)
    this.name = 'GitHubError'
    this.kind = kind
    this.status = status
    this.retryAt = retryAt
  }
}

export interface RepoInfo {
  readonly fullName: string
  readonly defaultBranch: string
  readonly canPush: boolean
}

export interface TreeListing {
  readonly truncated: boolean
  readonly entries: ReadonlyArray<{ path: string; type: 'blob' | 'tree' | 'commit'; sha: string }>
}

/** Exactly one of `content` (new text), `sha` (existing blob), or `sha: null` (delete). */
export type TreeChange =
  | { readonly path: string; readonly content: string }
  | { readonly path: string; readonly sha: string | null }

export interface GitHubClientOptions extends RepoRef {
  readonly token: string
  readonly fetch?: typeof fetch
  readonly now?: () => number
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly random?: () => number
  /** Attempts for reads and content-addressed writes when the server or network fails. */
  readonly maxAttempts?: number
}

interface RequestOptions {
  readonly body?: unknown
  readonly headers?: Record<string, string>
  readonly signal?: AbortSignal
  /** Repeating a ref update or a contents write could act twice; those are tried once. */
  readonly retry?: boolean
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/** Thin typed client for the few endpoints sync needs (ADR 0004). */
export class GitHubClient {
  readonly owner: string
  readonly repo: string
  private readonly token: string
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  private readonly random: () => number
  private readonly maxAttempts: number

  constructor(options: GitHubClientOptions) {
    this.owner = options.owner
    this.repo = options.repo
    this.token = options.token
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init))
    this.now = options.now ?? Date.now
    this.sleep = options.sleep ?? abortableSleep
    this.random = options.random ?? Math.random
    this.maxAttempts = options.maxAttempts ?? 3
  }

  private async request(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<Response> {
    const url = `${API_BASE}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${path}`
    const attempts = options.retry === false ? 1 : this.maxAttempts
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.send(method, url, options)
      } catch (error) {
        const transient =
          error instanceof GitHubError && (error.kind === 'server' || error.kind === 'network')
        if (!transient || attempt >= attempts) throw error
        await this.sleep(500 * 2 ** (attempt - 1) * (1 + this.random()), options.signal)
      }
    }
  }

  private async send(method: string, url: string, options: RequestOptions): Promise<Response> {
    let response: Response
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': API_VERSION,
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...options.headers,
        },
        // The browser cache would answer polls for up to 60 s without asking GitHub (spike S1).
        cache: 'no-store',
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      })
    } catch (error) {
      if (isAbortError(error)) throw error
      throw new GitHubError('network', 'Could not reach GitHub.')
    }
    if (response.ok || response.status === 304) return response
    throw await this.toError(response)
  }

  private async toError(response: Response): Promise<GitHubError> {
    const { status, headers } = response
    let detail = ''
    try {
      const data: unknown = await response.json()
      if (typeof data === 'object' && data !== null && 'message' in data) {
        detail = String(data.message).slice(0, 200)
      }
    } catch {
      // No JSON body: the status alone decides.
    }

    if (status === 401) return new GitHubError('auth', 'GitHub rejected the token.', status)
    if (status === 403 || status === 429) {
      const retryAfter = Number(headers.get('retry-after'))
      const exhausted = headers.get('x-ratelimit-remaining') === '0'
      if (status === 429 || exhausted || retryAfter > 0 || /rate limit/i.test(detail)) {
        const reset = Number(headers.get('x-ratelimit-reset')) * 1000
        const retryAt =
          retryAfter > 0
            ? this.now() + retryAfter * 1000
            : exhausted && reset > 0
              ? reset
              : this.now() + 60_000
        return new GitHubError('rate-limit', 'GitHub rate limit reached.', status, retryAt)
      }
      return new GitHubError('forbidden', detail || 'GitHub refused the request.', status)
    }
    if (status === 404) return new GitHubError('not-found', 'Not found on GitHub.', status)
    if (status === 409) {
      const kind = /empty/i.test(detail) ? 'empty-repo' : 'not-fast-forward'
      return new GitHubError(kind, detail || 'Conflict on GitHub.', status)
    }
    // The second text comes when two updates arrive at the same moment (seen on the real GitHub).
    if (status === 422 && /fast forward|reference cannot be updated/i.test(detail)) {
      return new GitHubError('not-fast-forward', detail, status)
    }
    if (status >= 500) return new GitHubError('server', `GitHub answered ${status}.`, status)
    return new GitHubError('invalid', detail || `GitHub answered ${status}.`, status)
  }

  private async json<T>(method: string, path: string, options?: RequestOptions): Promise<T> {
    const response = await this.request(method, path, options)
    return (await response.json()) as T
  }

  async getRepo(signal?: AbortSignal): Promise<RepoInfo> {
    const data = await this.json<{
      full_name: string
      default_branch: string
      permissions?: { push?: boolean }
    }>('GET', '', { signal })
    return {
      fullName: data.full_name,
      defaultBranch: data.default_branch,
      canPush: data.permissions?.push === true,
    }
  }

  /** Branch tip, or `'unchanged'` when it still matches `etag` (free of rate limit). */
  async getHead(
    branch: string,
    options: { etag?: string | null; signal?: AbortSignal } = {},
  ): Promise<{ sha: string; etag: string | null } | 'unchanged'> {
    const response = await this.request('GET', `/git/ref/heads/${encodePath(branch)}`, {
      signal: options.signal,
      headers: options.etag ? { 'If-None-Match': options.etag } : {},
    })
    if (response.status === 304) return 'unchanged'
    const data = (await response.json()) as { object: { sha: string } }
    return { sha: data.object.sha, etag: response.headers.get('etag') }
  }

  async getCommitTree(sha: string, signal?: AbortSignal): Promise<string> {
    const data = await this.json<{ tree: { sha: string } }>('GET', `/git/commits/${sha}`, {
      signal,
    })
    return data.tree.sha
  }

  async getTree(sha: string, recursive: boolean, signal?: AbortSignal): Promise<TreeListing> {
    const data = await this.json<{ truncated?: boolean; tree: TreeListing['entries'] }>(
      'GET',
      `/git/trees/${sha}${recursive ? '?recursive=1' : ''}`,
      { signal },
    )
    return { truncated: data.truncated === true, entries: data.tree }
  }

  async getBlob(sha: string, signal?: AbortSignal): Promise<Uint8Array> {
    const response = await this.request('GET', `/git/blobs/${sha}`, {
      signal,
      headers: { Accept: 'application/vnd.github.raw+json' },
    })
    return new Uint8Array(await response.arrayBuffer())
  }

  async createBlob(bytes: Uint8Array, signal?: AbortSignal): Promise<string> {
    const data = await this.json<{ sha: string }>('POST', '/git/blobs', {
      signal,
      body: { content: bytesToBase64(bytes), encoding: 'base64' },
    })
    return data.sha
  }

  async createTree(
    baseTree: string,
    changes: readonly TreeChange[],
    signal?: AbortSignal,
  ): Promise<string> {
    const data = await this.json<{ sha: string }>('POST', '/git/trees', {
      signal,
      body: {
        base_tree: baseTree,
        tree: changes.map((change) => ({ mode: '100644', type: 'blob', ...change })),
      },
    })
    return data.sha
  }

  async createCommit(
    input: { message: string; tree: string; parent: string },
    signal?: AbortSignal,
  ): Promise<string> {
    const data = await this.json<{ sha: string }>('POST', '/git/commits', {
      signal,
      body: { message: input.message, tree: input.tree, parents: [input.parent] },
    })
    return data.sha
  }

  /** Never forces (`AGENTS.md` rule 6): a branch that moved on fails as `not-fast-forward`. */
  async updateHead(branch: string, sha: string, signal?: AbortSignal): Promise<void> {
    await this.request('PATCH', `/git/refs/heads/${encodePath(branch)}`, {
      signal,
      retry: false,
      body: { sha, force: false },
    })
  }

  /** Creates one new file through the Contents API, the only write an empty repository accepts. */
  async createFile(
    path: string,
    text: string,
    options: { message: string; branch: string },
    signal?: AbortSignal,
  ): Promise<string> {
    const data = await this.json<{ commit: { sha: string } }>(
      'PUT',
      `/contents/${encodePath(path)}`,
      {
        signal,
        retry: false,
        body: {
          message: options.message,
          branch: options.branch,
          content: bytesToBase64(new TextEncoder().encode(text)),
        },
      },
    )
    return data.commit.sha
  }
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}
