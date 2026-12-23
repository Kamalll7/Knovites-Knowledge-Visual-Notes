import { createStore, type StoreApi } from 'zustand/vanilla'
import { buildExportZip, type ExportResult } from '@/app/export/build-zip'
import type { WorkspaceStoreApi } from '@/app/store'
import type { ConflictChoice, MergeConflict } from '@/domain/merge'
import { serializeCanvasJson, serializeNodeJson } from '@/domain/serialize'
import { isVirtualRootId, resolveCanvasFilePath, resolveNodeFilePath } from '@/domain/tree'
import {
  appendErrorLog,
  applyChangeset,
  clearLocalData,
  eraseEverything,
  forgetSyncedVersions,
  getErrorLogs,
  isDemoWorkspace,
  loadAutoSyncSeconds,
  loadConnection,
  loadSyncBase,
  loadSyncedRepo,
  removeConflicts,
  removeConnection,
  saveAutoSyncSeconds,
  saveConnection,
  setDemoWorkspace,
  summarizeLocalData,
  watchPendingFiles,
  type ErrorLogLevel,
  type ErrorLogRecord,
  type KnovitesDatabase,
  type LocalDataSummary,
  type PendingFile,
  type SyncConnection,
} from '@/storage'
import {
  checkRepo,
  describeConnectError,
  initializeRepo,
  type ConnectProblem,
  type RepoCheck,
} from '@/sync/connect'
import { SyncEngine, type FileNotice, type PullOutcome } from '@/sync/engine'
import { GitHubClient, GitHubError, isAbortError, type GitHubErrorKind } from '@/sync/github-client'

export { parseRepoInput } from '@/sync/connect'
export type RepoReady = Exclude<RepoCheck, { status: 'problem' }>

export const POLL_INTERVAL_MS = 60_000
const BACKOFF_START_MS = 2_000
const BACKOFF_MAX_MS = 5 * 60_000
export const AUTO_SYNC_CHOICES = [0, 10, 30, 60, 300] as const

export type SyncStatus =
  'local-only' | 'saved-locally' | 'syncing' | 'synced' | 'offline' | 'error' | 'conflict'

export interface SyncProblem {
  readonly kind: GitHubErrorKind | 'unknown'
  /** Epoch ms of the next automatic attempt; `null` when the user has to act first. */
  readonly retryAt: number | null
}

export type SyncEvent =
  | { readonly kind: 'pulled' }
  | { readonly kind: 'conflict'; readonly count: number }
  | { readonly kind: 'needs-attention'; readonly problem: SyncProblem['kind'] }

export interface ConnectionDetails {
  readonly owner: string
  readonly repo: string
  readonly branch: string
}

export interface ConnectInput extends SyncConnection {
  readonly initialize: boolean
  /** What happens to notes on this device that do not come from this repository. */
  readonly localNotes: 'add' | 'remove'
}

export interface LocalNotesQuestion extends LocalDataSummary {
  /** The notes were synced with this repository before, so nothing has to be decided. */
  readonly sameRepo: boolean
}

export interface SyncState {
  /** `false` until the saved connection is known, so that no wrong status flashes up. */
  readonly ready: boolean
  readonly connection: ConnectionDetails | null
  readonly demo: boolean
  readonly running: 'sync' | 'pull' | null
  readonly online: boolean
  readonly problem: SyncProblem | null
  /** The user stopped a transfer; nothing starts by itself until they continue. */
  readonly paused: boolean
  /** The notes of the repository are not on this device completely yet. */
  readonly importing: boolean
  readonly progress: { readonly done: number; readonly total: number } | null
  readonly pending: readonly PendingFile[]
  readonly conflicts: readonly MergeConflict[]
  readonly notices: readonly FileNotice[]
  readonly lastSyncedAt: string | null
  readonly autoSyncSeconds: number
  readonly event: SyncEvent | null
  readonly exporting: { done: number; total: number } | null

  syncNow: () => Promise<void>
  pullOnly: () => Promise<void>
  cancel: () => void
  checkConnection: (
    input: SyncConnection,
    signal?: AbortSignal,
  ) => Promise<{ check: RepoCheck; local: LocalNotesQuestion }>
  connect: (input: ConnectInput) => Promise<{ ok: true } | { ok: false; problem: ConnectProblem }>
  disconnect: (options: { removeNotes: boolean }) => Promise<void>
  summarizeNotes: () => Promise<LocalDataSummary>
  loadDemo: () => Promise<boolean>
  setAutoSyncSeconds: (seconds: number) => Promise<void>
  resolveConflicts: (
    decisions: ReadonlyArray<{ conflict: MergeConflict; choice: ConflictChoice }>,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
  loadLog: () => Promise<ErrorLogRecord[]>
  /** Packs all notes (`FR-EXP-01`); `null` when an export is already running. */
  exportZip: () => Promise<ExportResult | null>
  /** Empties the database of this browser. The page has to be reloaded afterwards (`FR-SET-02`). */
  resetLocalData: () => Promise<boolean>
  clearEvent: () => void
}

export type SyncStoreApi = StoreApi<SyncState>

export interface SyncController {
  readonly store: SyncStoreApi
  /** Call after the workspace is loaded, and again whenever this tab gains or loses writing. */
  readonly start: (role: 'writer' | 'readonly') => Promise<void>
  readonly setOnline: (online: boolean) => void
  readonly setVisible: (visible: boolean) => void
  readonly stop: () => void
}

/** One status for the indicator (`FR-SYNC-01`), the most urgent first. */
export function selectSyncStatus(state: SyncState): SyncStatus {
  if (state.connection === null) return 'local-only'
  if (state.conflicts.length > 0) return 'conflict'
  if (state.running !== null) return 'syncing'
  if (!state.online) return 'offline'
  if (state.problem !== null) return 'error'
  return state.pending.length > 0 || state.importing ? 'saved-locally' : 'synced'
}

const unavailable = async (): Promise<never> => {
  throw new Error('Sync is not available here.')
}

const INITIAL: SyncState = {
  ready: false,
  connection: null,
  demo: false,
  running: null,
  online: true,
  problem: null,
  paused: false,
  importing: false,
  progress: null,
  pending: [],
  conflicts: [],
  notices: [],
  lastSyncedAt: null,
  autoSyncSeconds: 30,
  event: null,
  exporting: null,
  syncNow: async () => {},
  pullOnly: async () => {},
  cancel: () => {},
  checkConnection: unavailable,
  connect: unavailable,
  disconnect: async () => {},
  summarizeNotes: unavailable,
  loadDemo: async () => false,
  setAutoSyncSeconds: async () => {},
  resolveConflicts: unavailable,
  loadLog: async () => [],
  exportZip: unavailable,
  resetLocalData: async () => false,
  clearEvent: () => {},
}

/** For places without a database, such as tests of single components. */
export function createInertSyncStore(): SyncStoreApi {
  return createStore<SyncState>(() => ({ ...INITIAL, ready: true }))
}

/** Errors that repeat until the user changes something; retrying only wastes requests. */
const NEEDS_USER: ReadonlySet<SyncProblem['kind']> = new Set([
  'auth',
  'forbidden',
  'not-found',
  'empty-repo',
  'invalid',
])

export interface SyncControllerDeps {
  readonly db: KnovitesDatabase
  readonly workspace: WorkspaceStoreApi
  readonly fetch?: typeof fetch
  readonly random?: () => number
}

function isSameRepo(
  known: { repo: string; branch: string } | null,
  target: ConnectionDetails,
): boolean {
  return (
    known?.repo.toLowerCase() === `${target.owner}/${target.repo}`.toLowerCase() &&
    known.branch === target.branch
  )
}

/** Edits that an open page has not saved yet reach the database first. */
export function saveOpenEdits(workspace: WorkspaceStoreApi): Promise<void> {
  return workspace
    .getState()
    .applyExternal(async () => ({ result: undefined, changedCanvases: null }))
}

/** Decides when to sync and keeps the state the UI shows (`FR-SYNC-01`, `04`, `06`, `08`). */
export function createSyncController(deps: SyncControllerDeps): SyncController {
  const { db, workspace } = deps
  const random = deps.random ?? Math.random
  let engine: SyncEngine | null = null
  let role: 'writer' | 'readonly' = 'readonly'
  let visible = true
  let failures = 0
  let current: { abort: AbortController; done: Promise<void> } | null = null
  /** Another run was requested while one was active, or while a deletion could be undone. */
  let again: 'sync' | 'pull' | null = null
  let background: AbortController | null = null
  let autoTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let stopWatching: (() => void) | null = null
  let stopWorkspace: (() => void) | null = null
  /** Only the newest `start` may finish; a role can change while an older one still loads. */
  let starts = 0

  const store = createStore<SyncState>(() => ({ ...INITIAL, ...actions() }))
  const get = store.getState
  const set = store.setState

  const log = (level: ErrorLogLevel, code: string, message: string) =>
    appendErrorLog(db, { timestamp: new Date().toISOString(), level, code, message }).catch(
      () => {},
    )

  const makeClient = (connection: SyncConnection) =>
    new GitHubClient({ ...connection, ...(deps.fetch ? { fetch: deps.fetch } : {}) })

  const makeEngine = (connection: SyncConnection) =>
    new SyncEngine({
      db,
      client: makeClient(connection),
      branch: connection.branch,
      applyExternal: (step) => workspace.getState().applyExternal(step),
      onProgress: (progress) => set({ progress }),
    })

  // --- Timers ---------------------------------------------------------------------------------

  const clearAuto = () => {
    if (autoTimer !== null) clearTimeout(autoTimer)
    autoTimer = null
  }

  const scheduleAuto = () => {
    clearAuto()
    const { autoSyncSeconds, pending, problem, paused, conflicts, online } = get()
    if (role !== 'writer' || !engine || !online || paused || conflicts.length > 0) return
    if (problem && problem.retryAt === null) return
    // A failed pull has nothing pending but still wants its retry.
    if (!problem && (pending.length === 0 || autoSyncSeconds === 0)) return
    const quiet = pending.length > 0 && autoSyncSeconds > 0 ? autoSyncSeconds * 1000 : 0
    const wait = problem?.retryAt ? problem.retryAt - Date.now() : 0
    const kind = pending.length > 0 && autoSyncSeconds > 0 ? 'sync' : 'pull'
    autoTimer = setTimeout(() => void run(kind), Math.max(problem ? 0 : quiet, wait, 0))
  }

  const poll = () => {
    const { online, problem, paused, conflicts } = get()
    if (!visible || !online || paused || problem || conflicts.length > 0) return
    void run('pull')
  }

  // --- Running --------------------------------------------------------------------------------

  const refreshBase = async () => {
    const base = await loadSyncBase(db)
    let { conflicts } = base
    if (workspace.getState().pendingUndoDelete === null && conflicts.length > 0) {
      // A question about a note that no longer exists has no answer.
      const { nodes } = workspace.getState().tree
      const gone = conflicts.filter((c) => !isVirtualRootId(c.nodeId) && !(c.nodeId in nodes))
      if (gone.length > 0) {
        await removeConflicts(db, new Set(gone.map((conflict) => conflict.id)))
        conflicts = conflicts.filter((conflict) => !gone.includes(conflict))
      }
    }
    set({
      conflicts,
      lastSyncedAt: base.lastSyncedAt,
      importing: get().connection !== null && base.commitSha === null,
    })
    return conflicts
  }

  const reportPull = async (pull: Extract<PullOutcome, { status: 'merged' }>) => {
    for (const entry of pull.log) {
      await log(
        entry.code === 'invalid-remote-file' ? 'warn' : 'info',
        `sync_${entry.code.replaceAll('-', '_')}`,
        entry.path,
      )
    }
    if (pull.conflicts.length > 0) {
      // The event itself comes once at the end of the run, see `execute`.
      await log('warn', 'sync_conflict', `${pull.conflicts.length} to decide`)
    } else if (pull.changed) set({ event: { kind: 'pulled' } })
    if (pull.changed) await log('info', 'sync_pulled', '')
  }

  const run = (kind: 'sync' | 'pull'): Promise<void> => {
    if (current) {
      again = kind === 'sync' || again === 'sync' ? 'sync' : 'pull'
      // The caller waits for the run it asked for, not only for the one already going on.
      return current.done.then(() => current?.done)
    }
    if (!engine || role !== 'writer' || !get().online) return Promise.resolve()
    clearAuto()
    // At once: "Synced" must not stay visible after the user asked for a sync.
    set({ running: kind, progress: null })
    const abort = new AbortController()
    // `execute` starts in a microtask, so `current` is always set before it can finish.
    const done = Promise.resolve().then(() => execute(engine!, kind, abort.signal))
    current = { abort, done }
    return done
  }

  const execute = async (active: SyncEngine, kind: 'sync' | 'pull', signal: AbortSignal) => {
    let waitForUndo = false
    try {
      if ((await refreshBase()).length > 0) return
      if (workspace.getState().storageError !== null) return
      const firstImport = get().importing
      if (kind === 'pull') {
        const pull = await active.pull(signal)
        waitForUndo = pull.status === 'undo-pending'
        if (pull.status === 'merged' && !firstImport) await reportPull(pull)
      } else {
        await saveOpenEdits(workspace)
        const push = await active.push(signal)
        waitForUndo = push.status === 'undo-pending'
        if (push.status !== 'undo-pending' && !firstImport) {
          for (const pull of push.pulls) await reportPull(pull)
        }
        if (push.status === 'done') {
          set({ notices: push.notices })
          if (push.commitSha !== null) {
            const short = push.commitSha.slice(0, 7)
            await log(
              'info',
              'sync_pushed',
              `${push.files} ${push.files === 1 ? 'file' : 'files'} in commit ${short}`,
            )
          }
        }
      }
      failures = 0
      set({ problem: null })
    } catch (error) {
      if (!isAbortError(error)) await fail(error)
    } finally {
      const conflicts = await refreshBase().catch(() => get().conflicts)
      if (conflicts.length > 0 && get().event?.kind !== 'needs-attention') {
        set({ event: { kind: 'conflict', count: conflicts.length } })
      }
      current = null
      set({ running: null, progress: null })
      const next = again
      again = waitForUndo ? kind : null
      if (next && !waitForUndo && !get().problem && !signal.aborted) void run(next)
      else scheduleAuto()
      if (!signal.aborted) void loadCanvasesInBackground(active)
    }
  }

  const fail = async (error: unknown) => {
    const kind = error instanceof GitHubError ? error.kind : 'unknown'
    failures += 1
    let retryAt: number | null = null
    if (!NEEDS_USER.has(kind)) {
      const backoff = Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** (failures - 1))
      const limit = error instanceof GitHubError ? error.retryAt : null
      retryAt = limit ?? Date.now() + backoff * (0.5 + random() / 2)
    }
    const isNew = get().problem?.kind !== kind
    set({ problem: { kind, retryAt } })
    if (isNew && retryAt === null) set({ event: { kind: 'needs-attention', problem: kind } })
    const status = error instanceof GitHubError && error.status !== null ? ` (${error.status})` : ''
    await log('error', `sync_${kind.replaceAll('-', '_')}`, `Sync failed: ${kind}${status}`)
  }

  const loadCanvasesInBackground = async (active: SyncEngine) => {
    if (background || get().importing || get().problem) return
    background = new AbortController()
    try {
      await active.loadRemainingCanvases(background.signal, () =>
        workspace.getState().refreshCanvasIndex(),
      )
    } catch {
      // Opening a page downloads it too, and the next sync tries the rest again.
    } finally {
      background = null
    }
  }

  const interrupt = async () => {
    clearAuto()
    again = null
    background?.abort()
    const running = current
    running?.abort.abort()
    await running?.done
  }

  const attach = (connection: SyncConnection | null) => {
    engine = connection ? makeEngine(connection) : null
    const active = engine
    workspace.getState().setRemoteContent(
      active
        ? {
            loadCanvas: (nodeId) => active.loadCanvas(nodeId),
            loadAsset: (nodeId, path) => active.loadAsset(nodeId, path),
          }
        : null,
    )
    stopWatching?.()
    stopWatching = connection
      ? watchPendingFiles(db, (pending) => {
          set({ pending })
          if (!current) scheduleAuto()
        })
      : null
    failures = 0
    set({
      connection: connection && {
        owner: connection.owner,
        repo: connection.repo,
        branch: connection.branch,
      },
      problem: null,
      paused: false,
      notices: [],
      ...(connection ? {} : { pending: [], conflicts: [], importing: false, lastSyncedAt: null }),
    })
  }

  const syncAfterRequest = async (kind: 'sync' | 'pull') => {
    failures = 0
    set({ paused: false, problem: null })
    await run(kind)
  }

  // --- Actions for the UI -----------------------------------------------------------------------

  function actions(): Partial<SyncState> {
    return {
      syncNow: () => syncAfterRequest('sync'),
      pullOnly: () => syncAfterRequest('pull'),
      cancel: () => {
        if (!current) return
        set({ paused: true })
        again = null
        current.abort.abort()
      },

      checkConnection: async (input, signal) => {
        const [check, summary, synced] = await Promise.all([
          checkRepo(makeClient(input), input.branch, signal),
          summarizeLocalData(db),
          loadSyncedRepo(db),
        ])
        const sameRepo = 'branch' in check && isSameRepo(synced, { ...input, branch: check.branch })
        return { check, local: { ...summary, sameRepo } }
      },

      connect: async ({ initialize, localNotes, ...connection }) => {
        if (role !== 'writer') return { ok: false, problem: 'read-only-tab' }
        await interrupt()
        if (localNotes === 'add' && !(await summarizeLocalData(db)).complete) {
          // Parts of these notes exist only in the other repository and cannot be sent from here.
          if (!isSameRepo(await loadSyncedRepo(db), connection))
            return { ok: false, problem: 'incomplete-notes' }
        }
        if (initialize) {
          try {
            const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
            await initializeRepo(makeClient(connection), connection.branch, now)
          } catch (error) {
            return { ok: false, problem: describeConnectError(error) }
          }
        }
        const synced = await loadSyncedRepo(db)
        const repo = `${connection.owner}/${connection.repo}`
        const sameRepo = isSameRepo(synced, connection)
        if (!sameRepo) {
          await workspace.getState().finalizePendingDelete()
          if (localNotes === 'remove') {
            await clearLocalData(db)
            await workspace.getState().hydrate()
          } else if (synced) await forgetSyncedVersions(db)
          await setDemoWorkspace(db, false)
          set({ demo: false })
        }
        // Same spelling as before, or the notes would look like they come from another repository.
        const [owner, name] = sameRepo
          ? synced!.repo.split('/')
          : [connection.owner, connection.repo]
        const saved = { ...connection, owner: owner!, repo: name! }
        await saveConnection(db, saved)
        attach(saved)
        await refreshBase()
        await log('info', 'sync_connected', repo)
        void run('sync')
        return { ok: true }
      },

      disconnect: async ({ removeNotes }) => {
        if (role !== 'writer') return
        await interrupt()
        await removeConnection(db)
        attach(null)
        if (removeNotes) {
          await clearLocalData(db)
          await workspace.getState().hydrate()
        }
      },

      summarizeNotes: () => summarizeLocalData(db),

      loadDemo: async () => {
        const { isReadOnlyTab, tree } = workspace.getState()
        if (isReadOnlyTab || Object.keys(tree.nodes).length > 0) return false
        const { DEMO_DATASET } = await import('@/domain/datasets')
        const { entries, canvases } = DEMO_DATASET
        await applyChangeset(db, {
          upserts: [
            ...entries.flatMap(({ path, node }) =>
              node ? [{ path: resolveNodeFilePath(path), content: serializeNodeJson(node) }] : [],
            ),
            ...Object.entries(canvases).map(([path, canvas]) => ({
              path: resolveCanvasFilePath(path),
              content: serializeCanvasJson(canvas),
            })),
          ],
          moves: [],
          deletes: [],
        })
        await setDemoWorkspace(db, true)
        await workspace.getState().hydrate()
        set({ demo: true })
        return true
      },

      setAutoSyncSeconds: async (seconds) => {
        await saveAutoSyncSeconds(db, seconds)
        set({ autoSyncSeconds: seconds })
        scheduleAuto()
      },

      resolveConflicts: async (decisions) => {
        for (const { conflict, choice } of decisions) {
          const result = await workspace.getState().applyConflictChoice(conflict, choice)
          if (!result.ok && result.reason !== 'not_found') {
            await refreshBase()
            return { ok: false, message: result.message }
          }
          await removeConflicts(db, new Set([conflict.id]))
        }
        if ((await refreshBase()).length === 0) void run('sync')
        return { ok: true }
      },

      loadLog: async () => (await getErrorLogs(db)).reverse(),
      exportZip: async () => {
        if (get().exporting) return null
        set({ exporting: { done: 0, total: 0 } })
        try {
          // The latest edits belong in a backup. A read-only tab has none of its own.
          if (role === 'writer') await saveOpenEdits(workspace).catch(() => {})
          const active = engine
          return await buildExportZip({
            db,
            now: new Date(),
            download: active && get().online ? (sha) => active.downloadFile(sha) : null,
            onProgress: (exporting) => set({ exporting }),
          })
        } finally {
          set({ exporting: null })
        }
      },

      resetLocalData: async () => {
        if (role !== 'writer') return false
        await interrupt()
        attach(null)
        if (workspace.getState().storageError !== null) await eraseEverything(db)
        else {
          await workspace.getState().applyExternal(async () => {
            await eraseEverything(db)
            return { result: undefined, changedCanvases: null }
          })
        }
        return true
      },

      clearEvent: () => set({ event: null }),
    }
  }

  return {
    store,
    start: async (nextRole) => {
      role = nextRole
      starts += 1
      const mine = starts
      if (nextRole === 'readonly') await interrupt()
      const connection = await loadConnection(db)
      const demo = await isDemoWorkspace(db)
      const autoSyncSeconds = await loadAutoSyncSeconds(db)
      if (mine !== starts) return
      set({ demo, autoSyncSeconds })
      attach(connection)
      await refreshBase()
      if (mine !== starts) return
      set({ ready: true })
      if (pollTimer !== null) clearInterval(pollTimer)
      pollTimer = nextRole === 'writer' ? setInterval(poll, POLL_INTERVAL_MS) : null
      stopWorkspace?.()
      stopWorkspace = workspace.subscribe((state, previous) => {
        if (state.pendingUndoDelete !== null || previous.pendingUndoDelete === null) return
        const waiting = again
        again = null
        if (waiting && !current) void run(waiting)
      })
      if (connection) void run('pull')
    },
    setOnline: (online) => {
      if (get().online === online) return
      set({ online, ...(online ? { problem: null } : {}) })
      if (!online || get().paused) return
      failures = 0
      void run(get().autoSyncSeconds > 0 ? 'sync' : 'pull')
    },
    setVisible: (next) => {
      visible = next
      const { pending, autoSyncSeconds, problem, paused } = get()
      if (next) poll()
      else if (pending.length > 0 && autoSyncSeconds > 0 && !problem && !paused) void run('sync')
    },
    stop: () => {
      starts += 1
      void interrupt()
      if (pollTimer !== null) clearInterval(pollTimer)
      stopWatching?.()
      stopWorkspace?.()
    },
  }
}
