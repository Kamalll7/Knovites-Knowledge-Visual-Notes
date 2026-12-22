import { serializeKnovitesJson } from '@/domain/serialize'
import { parseKnovitesJson } from '@/domain/schema'
import { GitHubError, type GitHubClient, type RepoRef } from '@/sync/github-client'

const META_FILE = 'knovites.json'

export type ConnectProblem =
  | 'token'
  | 'not-found'
  | 'read-only'
  | 'branch'
  | 'newer-version'
  | 'invalid-meta'
  | 'network'
  | 'rate-limit'
  | 'incomplete-notes'
  | 'read-only-tab'
  | 'unknown'

export type RepoCheck =
  | { readonly status: 'problem'; readonly problem: ConnectProblem }
  /** `empty` has no commit yet, `foreign` has files but no `knovites.json` (`FR-ONB-04`, `05`). */
  | { readonly status: 'empty' | 'foreign' | 'ready'; readonly branch: string }

/** Accepts `owner/name` and GitHub URLs (`FR-ONB-02`). */
export function parseRepoInput(input: string): RepoRef | null {
  const text = input
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/^git@github\.com:/i, '')
  const match = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(text)
  if (!match || match[2] === '.' || match[2] === '..') return null
  return { owner: match[1]!, repo: match[2]! }
}

export function describeConnectError(error: unknown): ConnectProblem {
  if (!(error instanceof GitHubError)) return 'unknown'
  switch (error.kind) {
    case 'auth':
      return 'token'
    case 'not-found':
      return 'not-found'
    case 'forbidden':
      return 'read-only'
    case 'network':
    case 'server':
      return 'network'
    case 'rate-limit':
      return 'rate-limit'
    default:
      return 'unknown'
  }
}

/** Validates a connection before anything is saved (`FR-ONB-03`). */
export async function checkRepo(
  client: GitHubClient,
  wantedBranch: string,
  signal?: AbortSignal,
): Promise<RepoCheck> {
  try {
    const repo = await client.getRepo(signal)
    if (!repo.canPush) return { status: 'problem', problem: 'read-only' }
    const branch = wantedBranch.trim() || repo.defaultBranch
    let head: string
    try {
      const ref = await client.getHead(branch, { signal })
      if (ref === 'unchanged') return { status: 'problem', problem: 'unknown' }
      head = ref.sha
    } catch (error) {
      if (!(error instanceof GitHubError)) throw error
      if (error.kind === 'empty-repo') return { status: 'empty', branch }
      if (error.kind === 'not-found') return { status: 'problem', problem: 'branch' }
      throw error
    }
    const tree = await client.getTree(await client.getCommitTree(head, signal), false, signal)
    const meta = tree.entries.find((entry) => entry.path === META_FILE && entry.type === 'blob')
    if (!meta) return { status: 'foreign', branch }
    const parsed = parseKnovitesJson(
      new TextDecoder().decode(await client.getBlob(meta.sha, signal)),
    )
    if (parsed.status === 'ok') return { status: 'ready', branch }
    const problem = parsed.status === 'newer-schema' ? 'newer-version' : 'invalid-meta'
    return { status: 'problem', problem }
  } catch (error) {
    if (error instanceof GitHubError) {
      return { status: 'problem', problem: describeConnectError(error) }
    }
    throw error
  }
}

/** Adds `knovites.json`. Existing files are not touched. */
export async function initializeRepo(
  client: GitHubClient,
  branch: string,
  now: string,
): Promise<void> {
  const text = serializeKnovitesJson({ schema: 1, title: 'Knovites', createdAt: now })
  await client.createFile(META_FILE, text, { message: 'knovites: initialize', branch })
}
