import type { MergeConflict, MergeLogEntry } from '@/domain/merge'
import {
  cacheBlobs,
  getMissingAssetSha,
  getUnloadedCanvasSha,
  listUnloadedCanvases,
  loadCachedBlobs,
  loadSyncBase,
  markPushed,
  mergeRemote,
  readAssetBytes,
  readPushSnapshot,
  storeAssetBytes,
  storeCanvasText,
  touchLastSynced,
  type KnovitesDatabase,
  type PushFile,
} from '@/storage'
import { buildCommitMessage } from '@/sync/commit-message'
import { forEachLimited } from '@/sync/concurrency'
import { gitBlobSha } from '@/sync/git-blob'
import { GitHubError, type GitHubClient, type TreeChange } from '@/sync/github-client'

const DOWNLOAD_CONCURRENCY = 6
const UPLOAD_CONCURRENCY = 4
const BACKGROUND_CONCURRENCY = 6
const MAX_PUSH_ATTEMPTS = 3
/** `FR-SYNC-07`; GitHub itself refuses blobs over 100 MB. */
const WARN_BYTES = 25 * 1024 * 1024
const BLOCK_BYTES = 90 * 1024 * 1024
/** Spike S1 only proved smaller inline trees, so bigger pushes use several requests. */
const INLINE_BYTES_PER_TREE = 2 * 1024 * 1024
const ENTRIES_PER_TREE = 500

export interface FileNotice {
  readonly path: string
  readonly reason: 'too-large' | 'large' | 'path-taken'
}

export type PullOutcome =
  | { readonly status: 'unchanged' | 'undo-pending' }
  | {
      readonly status: 'merged'
      readonly changed: boolean
      readonly conflicts: readonly MergeConflict[]
      readonly log: readonly MergeLogEntry[]
    }

type MergedPull = Extract<PullOutcome, { status: 'merged' }>

export type PushOutcome =
  | { readonly status: 'undo-pending' }
  | { readonly status: 'conflict'; readonly pulls: readonly MergedPull[] }
  | {
      readonly status: 'done'
      /** `null` when there was nothing to commit. */
      readonly commitSha: string | null
      readonly files: number
      readonly notices: readonly FileNotice[]
      /** Pulls that were needed because the branch had moved on. */
      readonly pulls: readonly MergedPull[]
    }

export interface SyncEngineOptions {
  readonly db: KnovitesDatabase
  readonly client: GitHubClient
  readonly branch: string
  readonly now?: () => string
  /**
   * Runs a step that replaces local records while no other write is in flight, and refreshes the
   * in-memory workspace afterwards.
   */
  readonly applyExternal: <T>(
    step: () => Promise<{ result: T; changedCanvases: readonly string[] | null }>,
  ) => Promise<T>
  readonly onProgress?: (progress: { done: number; total: number }) => void
}

/** Pull and push against one repository (`FR-SYNC-02`, `03`, `05`). Runs one at a time. */
export class SyncEngine {
  private readonly db: KnovitesDatabase
  private readonly client: GitHubClient
  private readonly branch: string
  private readonly now: () => string
  private readonly options: SyncEngineOptions
  private etag: string | null = null
  /** Images already on GitHub from a push that did not finish. */
  private readonly uploaded = new Set<string>()

  constructor(options: SyncEngineOptions) {
    this.options = options
    this.db = options.db
    this.client = options.client
    this.branch = options.branch
    this.now = options.now ?? (() => new Date().toISOString())
  }

  // --- Pull ---------------------------------------------------------------------------------

  async pull(signal?: AbortSignal): Promise<PullOutcome> {
    const base = await loadSyncBase(this.db)
    const head = await this.client.getHead(this.branch, {
      etag: base.commitSha === null ? null : this.etag,
      ...(signal ? { signal } : {}),
    })
    if (head === 'unchanged' || head.sha === base.commitSha) {
      if (head !== 'unchanged') this.etag = head.etag
      await touchLastSynced(this.db, this.now())
      return { status: 'unchanged' }
    }
    const files = await this.readTree(head.sha, signal)
    const outcome = await this.merge(head.sha, files, signal)
    // Only a finished merge makes this commit "seen", or an interrupted pull would never resume.
    if (outcome.status === 'merged') this.etag = head.etag
    return outcome
  }

  private async readTree(commitSha: string, signal?: AbortSignal): Promise<Map<string, string>> {
    const root = await this.client.getCommitTree(commitSha, signal)
    const files = new Map<string, string>()
    const all = await this.client.getTree(root, true, signal)
    if (!all.truncated) {
      for (const entry of all.entries) if (entry.type === 'blob') files.set(entry.path, entry.sha)
      return files
    }
    let level = [{ sha: root, prefix: '' }]
    while (level.length > 0) {
      const next: typeof level = []
      await forEachLimited(level, DOWNLOAD_CONCURRENCY, async ({ sha, prefix }) => {
        const listing = await this.client.getTree(sha, false, signal)
        if (listing.truncated) throw new GitHubError('invalid', 'A folder has too many files.')
        for (const entry of listing.entries) {
          if (entry.type === 'blob') files.set(prefix + entry.path, entry.sha)
          if (entry.type === 'tree')
            next.push({ sha: entry.sha, prefix: `${prefix}${entry.path}/` })
        }
      })
      level = next
    }
    return files
  }

  private async merge(
    commitSha: string,
    files: ReadonlyMap<string, string>,
    signal?: AbortSignal,
  ): Promise<PullOutcome> {
    const texts = new Map<string, string>()
    let total = 0
    for (;;) {
      signal?.throwIfAborted()
      const result = await this.options.applyExternal(async () => {
        const merged = await mergeRemote(this.db, { commitSha, files }, texts, this.now())
        return {
          result: merged,
          changedCanvases:
            merged.status === 'merged' && merged.changed ? merged.changedCanvases : null,
        }
      })
      if (result.status !== 'missing') return result

      for (const [sha, text] of await loadCachedBlobs(this.db, result.shas)) texts.set(sha, text)
      const wanted = result.shas.filter((sha) => !texts.has(sha))
      total += result.shas.length
      const report = () => this.options.onProgress?.({ done: total - remaining, total })
      let remaining = wanted.length
      report()
      await forEachLimited(wanted, DOWNLOAD_CONCURRENCY, async (sha) => {
        const text = await this.readText(sha, signal)
        texts.set(sha, text)
        await cacheBlobs(this.db, [{ sha, text }])
        remaining -= 1
        report()
      })
    }
  }

  private async readText(sha: string, signal?: AbortSignal): Promise<string> {
    try {
      // `ignoreBOM` keeps the text identical to the file, so its SHA stays the same.
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(
        await this.client.getBlob(sha, signal),
      )
    } catch (error) {
      // After a history rewrite on GitHub an old base version can be gone. An empty base makes
      // the merge ask instead of guessing.
      if (error instanceof GitHubError && error.kind === 'not-found') return ''
      throw error
    }
  }

  // --- Content on demand ----------------------------------------------------------------------

  /** Downloads one canvas if needed (`FR-SYNC-02`). */
  async loadCanvas(nodeId: string, signal?: AbortSignal): Promise<void> {
    const sha = await getUnloadedCanvasSha(this.db, nodeId)
    if (sha !== null) await storeCanvasText(this.db, nodeId, sha, await this.readText(sha, signal))
  }

  /** Downloads one image if needed. */
  async loadAsset(nodeId: string, path: string, signal?: AbortSignal): Promise<void> {
    const sha = await getMissingAssetSha(this.db, nodeId, path)
    if (sha === null) return
    await storeAssetBytes(this.db, nodeId, path, sha, await this.client.getBlob(sha, signal))
  }

  /** Content of any file of the repository, for an export (`FR-EXP-01`). Nothing is stored. */
  downloadFile(sha: string, signal?: AbortSignal): Promise<Uint8Array> {
    return this.client.getBlob(sha, signal)
  }

  /** Fills in all remaining canvases, so that search and cross-links know them. */
  async loadRemainingCanvases(signal: AbortSignal, onBatch: () => Promise<void>): Promise<void> {
    const missing = await listUnloadedCanvases(this.db)
    for (let i = 0; i < missing.length; i += 30) {
      await forEachLimited(missing.slice(i, i + 30), BACKGROUND_CONCURRENCY, async (item) => {
        const text = await this.readText(item.sha, signal)
        await storeCanvasText(this.db, item.nodeId, item.sha, text)
      })
      await onBatch()
    }
  }

  // --- Push -----------------------------------------------------------------------------------

  async push(signal?: AbortSignal): Promise<PushOutcome> {
    const pulls: MergedPull[] = []
    for (let attempt = 1; ; attempt += 1) {
      const pulled = await this.pull(signal)
      if (pulled.status === 'undo-pending') return { status: 'undo-pending' }
      if (pulled.status === 'merged') pulls.push(pulled)
      const base = await loadSyncBase(this.db)
      if (base.conflicts.length > 0) return { status: 'conflict', pulls }
      try {
        const done = await this.commitLocalChanges(base.commitSha!, base.files, signal)
        return done === null ? { status: 'undo-pending' } : { status: 'done', ...done, pulls }
      } catch (error) {
        const moved = error instanceof GitHubError && error.kind === 'not-fast-forward'
        if (!moved || attempt >= MAX_PUSH_ATTEMPTS) throw error
      }
    }
  }

  private async commitLocalChanges(
    parent: string,
    base: ReadonlyMap<string, string>,
    signal?: AbortSignal,
  ) {
    const snapshot = await readPushSnapshot(this.db, base)
    if (snapshot === null) return null

    const notices: FileNotice[] = []
    const pushed: Array<{ file: PushFile; sha: string }> = []
    const changes: Array<TreeChange & { bytes: number }> = []
    const onGitHub = new Set(base.values())
    const uploads: Array<{ sha: string; file: PushFile }> = []

    for (const file of snapshot.files) {
      signal?.throwIfAborted()
      const { source } = file
      if (isPathTaken(file.path, base)) {
        notices.push({ path: file.path, reason: 'path-taken' })
        continue
      }
      let { sha } = file
      let bytes = 0
      if (source.kind === 'asset' && (sha === null || !onGitHub.has(sha))) {
        const content = await readAssetBytes(this.db, source.nodeId, source.assetPath)
        if (content === null && sha === null) continue
        if (content !== null) {
          bytes = content.byteLength
          sha ??= await gitBlobSha(content)
          if (bytes <= BLOCK_BYTES && !this.uploaded.has(sha) && !onGitHub.has(sha)) {
            uploads.push({ sha, file })
          }
        }
      } else if (file.text !== null) {
        bytes = new TextEncoder().encode(file.text).byteLength
        sha = await gitBlobSha(file.text)
      }
      if (sha === null) continue
      if (bytes > BLOCK_BYTES) {
        notices.push({ path: file.path, reason: 'too-large' })
        continue
      }
      if (bytes > WARN_BYTES) notices.push({ path: file.path, reason: 'large' })
      pushed.push({ file, sha })
      if (base.get(file.path) === sha) continue
      if (file.text === null || onGitHub.has(sha)) changes.push({ path: file.path, sha, bytes: 0 })
      else changes.push({ path: file.path, content: file.text, bytes })
    }
    for (const extra of snapshot.extras) changes.push({ ...extra, bytes: 0 })
    for (const path of snapshot.deletes) changes.push({ path, sha: null, bytes: 0 })

    const files = new Map(base)
    for (const path of snapshot.deletes) files.delete(path)
    for (const { file, sha } of pushed) files.set(file.path, sha)
    for (const { path, sha } of snapshot.extras) files.set(path, sha)

    let commitSha: string | null = null
    if (changes.length > 0) {
      let progress = 0
      await forEachLimited(uploads, UPLOAD_CONCURRENCY, async ({ sha, file }) => {
        const { source } = file
        if (source.kind !== 'asset') return
        const content = await readAssetBytes(this.db, source.nodeId, source.assetPath)
        if (content !== null) await this.client.createBlob(content, signal)
        this.uploaded.add(sha)
        progress += 1
        this.options.onProgress?.({ done: progress, total: uploads.length })
      })
      let tree = await this.client.getCommitTree(parent, signal)
      for (const chunk of chunkChanges(changes)) {
        tree = await this.client.createTree(tree, chunk, signal)
      }
      const written = [
        ...changes.filter((change) => !('sha' in change) || change.sha !== null),
      ].map((change) => change.path)
      const message = buildCommitMessage(written, snapshot.deletes, base, snapshot.titles)
      commitSha = await this.client.createCommit({ message, tree, parent }, signal)
      await this.moveBranch(commitSha)
    }
    await markPushed(this.db, {
      commitSha: commitSha ?? parent,
      files,
      pushed,
      pendingDeletes: snapshot.pendingDeletes,
      now: this.now(),
    })
    return { commitSha, files: changes.length, notices }
  }

  /** Not abortable: from here on the commit may be on the branch, and that must be recorded. */
  private async moveBranch(commitSha: string): Promise<void> {
    try {
      await this.client.updateHead(this.branch, commitSha)
    } catch (error) {
      const unclear =
        error instanceof GitHubError && (error.kind === 'network' || error.kind === 'server')
      if (!unclear) throw error
      // The answer got lost, but the update may have worked. Pushing again would be wrong then.
      const head = await this.client.getHead(this.branch)
      if (head === 'unchanged' || head.sha !== commitSha) throw error
    }
  }
}

/** A plain file on GitHub where the note needs a folder; writing there would destroy that file. */
function isPathTaken(path: string, base: ReadonlyMap<string, string>): boolean {
  for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) {
    if (base.has(path.slice(0, i))) return true
  }
  return false
}

function* chunkChanges(
  changes: ReadonlyArray<TreeChange & { bytes: number }>,
): Generator<TreeChange[]> {
  let chunk: TreeChange[] = []
  let size = 0
  for (const { bytes, ...change } of changes) {
    const full = chunk.length >= ENTRIES_PER_TREE || size + bytes > INLINE_BYTES_PER_TREE
    if (chunk.length > 0 && full) {
      yield chunk
      chunk = []
      size = 0
    }
    chunk.push(change)
    size += bytes
  }
  if (chunk.length > 0) yield chunk
}
