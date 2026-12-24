import { castDraft } from 'immer'
import { createStore, type StoreApi } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { createIdGenerator, nowUtcIso } from '@/app/clock-id'
import { describeError } from '@/app/error-report'
import {
  ASSET_PATH_REGEX,
  createEmptyCanvas,
  extractKnovitesLinkTargetsFromCanvas,
  type CanvasJson,
  type NodeStatus,
  type NodeType,
  type SchemaIssue,
  type VirtualRootId,
} from '@/domain/schema'
import { applyConflictToCanvas, type ConflictChoice, type MergeConflict } from '@/domain/merge'
import { flattenCanvasText } from '@/domain/search'
import { serializeCanvasJson } from '@/domain/serialize'
import {
  VIRTUAL_ROOT_ID,
  buildTree,
  createNode as domainCreateNode,
  deleteNode as domainDeleteNode,
  isVirtualRootId,
  moveNode as domainMoveNode,
  renameNode as domainRenameNode,
  reorderNode as domainReorderNode,
  resolveCanvasFilePath,
  setNodeField,
  updateNodeMeta as domainUpdateNodeMeta,
  type Changeset,
  type ReorderNodeInput,
  type TreeBuildEntry,
  type TreeIssue,
  type TreeOperationErrorReason,
  type TreeState,
} from '@/domain/tree'
import {
  appendErrorLog,
  applyChangeset,
  copyAsset,
  loadAssetBlob,
  putAssetIfAbsent,
  finalizeSoftDeletes,
  getCanvasRecord,
  loadActiveCanvasDocs,
  loadTreeBuildEntries,
  restoreSoftDeletedSubtree,
  softDeleteSubtree,
  type ErrorLogRecord,
  type KnovitesDatabase,
  type RestoreSoftDeleteResult,
  type StoredCanvasRecord,
} from '@/storage'

export const UNDO_DELETE_TIMEOUT_MS = 10_000
export const HOME_PAGE_TITLE = 'Home' as const
export const HOME_PAGE_ROUTE = `/n/${VIRTUAL_ROOT_ID}` as const

/** IDs of corrupt nodes contain their folder path, so slashes must be encoded. */
export function getPageRouteForNode(nodeId: string): string {
  return isVirtualRootId(nodeId) ? HOME_PAGE_ROUTE : `/n/${encodeURIComponent(nodeId)}`
}

export function canMutateTreeNode(nodeId: string): boolean {
  return !isVirtualRootId(nodeId)
}

export interface RootHomeState {
  id: VirtualRootId
  title: string
  hasCanvas: boolean
  assets: string[]
  extraFiles: string[]
  corrupt: boolean
  corruptErrors?: SchemaIssue[]
  newerSchemaVersion?: number
}

export type PageTarget =
  | {
      kind: 'home'
      nodeId: VirtualRootId
      title: string
      route: string
      hasCanvas: boolean
      assets: string[]
      extraFiles: string[]
      canMutateTree: false
      corrupt: boolean
      corruptErrors?: SchemaIssue[]
      newerSchemaVersion?: number
    }
  | {
      kind: 'node'
      nodeId: string
      title: string
      path: string
      route: string
      hasCanvas: boolean
      assets: string[]
      extraFiles: string[]
      canMutateTree: boolean
      corrupt: boolean
      corruptErrors?: SchemaIssue[]
      newerSchemaVersion?: number
    }

export interface LoadedPageCanvas {
  nodeId: string
  exists: boolean
  doc: CanvasJson
  corrupt: boolean
  corruptErrors?: SchemaIssue[]
  newerSchemaVersion?: number
  /** Pass it to `savePageCanvas`, see `canvasRevisions`. */
  revision: number
}

export interface StorageErrorState {
  code: string
  message: string
}

export interface PendingUndoDelete {
  rootNodeId: string
  title: string
  nodeIds: string[]
  deletedAt: string
}

export type StoreActionErrorReason =
  TreeOperationErrorReason | 'readonly_tab' | 'storage_error' | 'invalid_path' | 'stale_canvas'

/** Result of page asset writes (`T4.8`). */
export type AssetOperationResult =
  { ok: true } | { ok: false; reason: StoreActionErrorReason; message: string }

export type StoreOperationResult =
  | {
      ok: true
      nodeId: string
    }
  | {
      ok: false
      reason: StoreActionErrorReason
      message: string
    }

export interface WorkspaceStorageAdapter {
  loadEntries: () => Promise<TreeBuildEntry[]>
  loadCanvas: (nodeId: string) => Promise<StoredCanvasRecord | undefined>
  loadActiveCanvases?: () => Promise<Array<{ nodeId: string; doc: CanvasJson }>>
  applyChangeset: (changeset: Changeset, options?: { now?: string }) => Promise<void>
  softDeleteSubtree: (nodeIds: readonly string[], deletedAt: string) => Promise<void>
  restoreSoftDeletedSubtree: (
    nodeIds: readonly string[],
    now?: string,
  ) => Promise<RestoreSoftDeleteResult>
  finalizeSoftDeletes: (now: string, nodeIds?: readonly string[]) => Promise<void>
  appendErrorLog: (entry: ErrorLogRecord) => Promise<void>
  /** Image assets (`FR-IMG`); optional so tree-only adapters keep working. */
  loadAsset?: (nodeId: string, path: string) => Promise<Blob | null>
  putAsset?: (nodeId: string, path: string, blob: Blob) => Promise<'created' | 'exists'>
  copyAsset?: (fromNodeId: string, toNodeId: string, path: string) => Promise<boolean>
}

/** Fetches content that is only on GitHub so far into local storage (`FR-SYNC-02`). */
export interface RemoteContent {
  loadCanvas: (nodeId: string) => Promise<void>
  loadAsset: (nodeId: string, path: string) => Promise<void>
}

export interface WorkspaceStoreDeps {
  storage: WorkspaceStorageAdapter
  now?: () => string
  generateId?: () => string
  undoTimeoutMs?: number
  initialReadOnly?: boolean
  initialLockSupported?: boolean
  onTakeOverWriter?: () => Promise<void>
}

export interface WorkspaceStoreState {
  hydrated: boolean
  tree: TreeState
  rootHome: RootHomeState
  canvasCrossLinks: Record<string, string[]>
  /** Flattened canvas text per node, the source of the search index (`FR-SRC-03`). */
  canvasTexts: Record<string, string>
  /** Counts how often sync replaced a canvas, so that an open page can take in the new version. */
  canvasRevisions: Record<string, number>
  /** Node focused on the map; the command palette adds new nodes there. */
  mapFocusId: string
  issues: TreeIssue[]
  pendingUndoDelete: PendingUndoDelete | null
  lastUndoResult: RestoreSoftDeleteResult | null
  hasUnsavedChanges: boolean
  storageError: StorageErrorState | null
  isReadOnlyTab: boolean
  isLockSupported: boolean
  hydrate: () => Promise<void>
  resolvePageTarget: (nodeId: string) => PageTarget | null
  loadPageCanvas: (nodeId: string) => Promise<LoadedPageCanvas>
  /** Refuses with `stale_canvas` when `doc` was made from an older `revision`. */
  savePageCanvas: (
    nodeId: string,
    doc: CanvasJson,
    revision?: number,
  ) => Promise<StoreOperationResult>
  /** Active asset bytes of a page, `null` when missing (`FR-IMG-04`). Rejects on storage errors. */
  loadPageAsset: (nodeId: string, path: string) => Promise<Blob | null>
  savePageAsset: (nodeId: string, path: string, blob: Blob) => Promise<AssetOperationResult>
  copyPageAsset: (
    fromNodeId: string,
    toNodeId: string,
    path: string,
  ) => Promise<AssetOperationResult>
  createNode: (input: {
    title: string
    parentId: string | null
    type?: NodeType
    status?: NodeStatus
    tags?: string[]
    color?: string | null
  }) => Promise<StoreOperationResult>
  renameNode: (input: { nodeId: string; title: string }) => Promise<StoreOperationResult>
  updateNodeMeta: (input: {
    nodeId: string
    type?: NodeType
    status?: NodeStatus
    color?: string | null
    tags?: readonly string[]
  }) => Promise<StoreOperationResult>
  /** Adds a cross-link to another node (`FR-LNK-01`). */
  addNodeLink: (input: {
    nodeId: string
    to: string
    label?: string
  }) => Promise<StoreOperationResult>
  removeNodeLink: (input: {
    nodeId: string
    to: string
    label?: string
  }) => Promise<StoreOperationResult>
  setMapFocusId: (nodeId: string) => void
  moveNode: (input: { nodeId: string; newParentId: string | null }) => Promise<StoreOperationResult>
  reorderNode: (
    input:
      { nodeId: string; direction: 'earlier' | 'later' } | { nodeId: string; targetIndex: number },
  ) => Promise<StoreOperationResult>
  deleteNode: (nodeId: string) => Promise<StoreOperationResult>
  undoDelete: () => Promise<boolean>
  clearLastUndoResult: () => void
  finalizePendingDelete: () => Promise<void>
  retrySave: () => Promise<boolean>
  setReadOnlyTab: (readOnly: boolean) => void
  setLockSupported: (supported: boolean) => void
  takeOverWriterLock: () => Promise<void>
  setRemoteContent: (remote: RemoteContent | null) => void
  /** An open page registers its autosave, so that a sync includes the latest edits. */
  registerPageFlush: (flush: () => Promise<void>) => () => void
  /**
   * Runs a storage step that replaces local records (a merge). Writes that already started finish
   * first, later ones wait and then see the new state. `changedCanvases: null` means nothing to
   * reload.
   */
  applyExternal: <T>(
    step: () => Promise<{ result: T; changedCanvases: readonly string[] | null }>,
  ) => Promise<T>
  /** Rereads canvas texts and cross-links after a background download. */
  refreshCanvasIndex: () => Promise<void>
  /** Carries out the user's decision about one conflict (`FR-CNF-02`, `FR-CNF-04`). */
  applyConflictChoice: (
    conflict: MergeConflict,
    choice: ConflictChoice,
  ) => Promise<StoreOperationResult>
  /** Adds an unexpected error to the local log (`FR-SET-04`), without its message. */
  reportError: (code: string, error: unknown) => void
  dispose: () => void
}

export type WorkspaceStoreApi = StoreApi<WorkspaceStoreState>

export function selectPageTarget(
  state: Pick<WorkspaceStoreState, 'tree' | 'rootHome'>,
  nodeId: string,
): PageTarget | null {
  if (isVirtualRootId(nodeId)) {
    return {
      kind: 'home',
      nodeId: VIRTUAL_ROOT_ID,
      title: state.rootHome.title,
      route: HOME_PAGE_ROUTE,
      hasCanvas: state.rootHome.hasCanvas,
      assets: state.rootHome.assets,
      extraFiles: state.rootHome.extraFiles,
      canMutateTree: false,
      corrupt: state.rootHome.corrupt,
      ...(state.rootHome.corruptErrors ? { corruptErrors: state.rootHome.corruptErrors } : {}),
      ...(state.rootHome.newerSchemaVersion !== undefined
        ? { newerSchemaVersion: state.rootHome.newerSchemaVersion }
        : {}),
    }
  }

  const node = state.tree.nodes[nodeId]
  if (!node) return null
  return {
    kind: 'node',
    nodeId: node.id,
    title: node.meta.title,
    path: node.path,
    route: getPageRouteForNode(node.id),
    hasCanvas: node.hasCanvas,
    assets: node.assets,
    extraFiles: node.extraFiles,
    canMutateTree: !node.corrupt && node.newerSchemaVersion === undefined,
    corrupt: node.corrupt,
    ...(node.corruptErrors ? { corruptErrors: node.corruptErrors } : {}),
    ...(node.newerSchemaVersion !== undefined
      ? { newerSchemaVersion: node.newerSchemaVersion }
      : {}),
  }
}

export function createDexieWorkspaceAdapter(db: KnovitesDatabase): WorkspaceStorageAdapter {
  return {
    loadEntries: () => loadTreeBuildEntries(db),
    loadCanvas: (nodeId) => getCanvasRecord(db, nodeId),
    loadActiveCanvases: () => loadActiveCanvasDocs(db),
    applyChangeset: (changeset, options) => applyChangeset(db, changeset, options),
    softDeleteSubtree: (nodeIds, deletedAt) => softDeleteSubtree(db, { nodeIds, deletedAt }),
    restoreSoftDeletedSubtree: (nodeIds, now) => restoreSoftDeletedSubtree(db, nodeIds, now),
    finalizeSoftDeletes: async (now, nodeIds) => {
      await finalizeSoftDeletes(db, now, nodeIds)
    },
    appendErrorLog: (entry) => appendErrorLog(db, entry),
    loadAsset: (nodeId, path) => loadAssetBlob(db, nodeId, path),
    putAsset: (nodeId, path, blob) => putAssetIfAbsent(db, nodeId, path, blob),
    copyAsset: (fromNodeId, toNodeId, path) => copyAsset(db, fromNodeId, toNodeId, path),
  }
}

export function createUnavailableStorageAdapter(reasonMessage: string): WorkspaceStorageAdapter {
  const rejectUnavailable = async (): Promise<never> => {
    throw new Error(reasonMessage)
  }
  return {
    loadEntries: rejectUnavailable,
    loadCanvas: rejectUnavailable,
    applyChangeset: rejectUnavailable,
    softDeleteSubtree: rejectUnavailable,
    restoreSoftDeletedSubtree: rejectUnavailable,
    finalizeSoftDeletes: rejectUnavailable,
    appendErrorLog: async () => {},
  }
}

function makeEmptyRootHomeState(): RootHomeState {
  return {
    id: VIRTUAL_ROOT_ID,
    title: HOME_PAGE_TITLE,
    hasCanvas: false,
    assets: [],
    extraFiles: [],
    corrupt: false,
  }
}

function buildRootHomeState(tree: TreeState): RootHomeState {
  return {
    id: VIRTUAL_ROOT_ID,
    title: HOME_PAGE_TITLE,
    hasCanvas: tree.rootHasCanvas ?? false,
    assets: tree.rootAssets ? [...tree.rootAssets] : [],
    extraFiles: tree.rootExtraFiles ? [...tree.rootExtraFiles] : [],
    corrupt: Boolean(tree.rootCanvasCorrupt),
    ...(tree.rootCanvasCorruptErrors ? { corruptErrors: tree.rootCanvasCorruptErrors } : {}),
    ...(tree.rootCanvasNewerSchemaVersion !== undefined
      ? { newerSchemaVersion: tree.rootCanvasNewerSchemaVersion }
      : {}),
  }
}

function guardNotVirtualRoot(
  nodeId: string,
  action: 'delete' | 'rename' | 'update' | 'move' | 'reorder',
): StoreOperationResult | null {
  if (isVirtualRootId(nodeId)) {
    return {
      ok: false,
      reason: 'cannot_mutate_root',
      message: `Cannot ${action} virtual root "${VIRTUAL_ROOT_ID}".`,
    }
  }
  return null
}

function collectSubtreeIds(tree: TreeState, rootId: string): string[] {
  const result: string[] = []
  const stack = [rootId]
  while (stack.length > 0) {
    const id = stack.pop()!
    const node = tree.nodes[id]
    if (!node) continue
    result.push(id)
    for (let i = node.childrenIds.length - 1; i >= 0; i -= 1) {
      stack.push(node.childrenIds[i]!)
    }
  }
  return result
}

function buildCanvasCrossLinksMap(
  canvases: ReadonlyArray<{ nodeId: string; doc: CanvasJson }>,
): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  for (const item of canvases) {
    const targets = extractKnovitesLinkTargetsFromCanvas(item.doc)
    if (targets.length > 0) {
      map[item.nodeId] = targets
    }
  }
  return map
}

function buildCanvasTextsMap(
  canvases: ReadonlyArray<{ nodeId: string; doc: CanvasJson }>,
): Record<string, string> {
  const map: Record<string, string> = {}
  for (const item of canvases) {
    const text = flattenCanvasText(item.doc)
    if (text.length > 0) map[item.nodeId] = text
  }
  return map
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }
  return 'IndexedDB write failed.'
}

export function createWorkspaceStore(deps: WorkspaceStoreDeps): WorkspaceStoreApi {
  const getNow = deps.now ?? nowUtcIso
  const generateId = deps.generateId ?? createIdGenerator()
  const undoTimeoutMs = deps.undoTimeoutMs ?? UNDO_DELETE_TIMEOUT_MS
  let undoTimer: ReturnType<typeof setTimeout> | null = null
  let pendingRetryOp: (() => Promise<void>) | null = null
  let remote: RemoteContent | null = null
  /** Set while `applyExternal` runs. */
  let gate: Promise<void> | null = null
  const writesInFlight = new Set<Promise<unknown>>()
  const pageFlushers = new Set<() => Promise<void>>()
  const flushPages = async () => {
    await Promise.all([...pageFlushers].map((flush) => flush()))
  }

  /** Starts at once (state updates stay synchronous) unless an external step is running. */
  const write = <T>(operation: () => Promise<T>): Promise<T> => {
    if (gate) return gate.then(() => write(operation))
    const running = operation()
    writesInFlight.add(running)
    const done = () => writesInFlight.delete(running)
    running.then(done, done)
    return running
  }

  const clearUndoTimer = () => {
    if (undoTimer !== null) {
      clearTimeout(undoTimer)
      undoTimer = null
    }
  }

  return createStore<WorkspaceStoreState>()(
    immer((set, get) => {
      const startUndoTimer = () => {
        clearUndoTimer()
        undoTimer = setTimeout(() => {
          undoTimer = null
          void get().finalizePendingDelete()
        }, undoTimeoutMs)
      }

      const recordStorageFailure = async (code: string, error: unknown) => {
        const message = extractErrorMessage(error)
        set((draft) => {
          draft.hasUnsavedChanges = true
          draft.storageError = { code, message }
        })
        try {
          await deps.storage.appendErrorLog({
            timestamp: getNow(),
            level: 'error',
            code,
            message,
          })
        } catch {
          // Storage itself may be unavailable or full; do not mask primary state
        }
      }

      /** Write guards shared by page asset operations (`T4.8`). */
      const guardAssetWrite = (nodeId: string, path: string): AssetOperationResult | null => {
        const state = get()
        if (state.isReadOnlyTab) {
          return {
            ok: false,
            reason: 'readonly_tab',
            message: 'This tab is read-only because another tab holds write access.',
          }
        }
        if (state.storageError !== null) {
          return {
            ok: false,
            reason: 'storage_error',
            message:
              'Cannot add images while local storage has unsaved changes. Retry saving first.',
          }
        }
        if (!ASSET_PATH_REGEX.test(path)) {
          return { ok: false, reason: 'invalid_path', message: `Invalid asset path "${path}".` }
        }
        if (!deps.storage.putAsset || !deps.storage.copyAsset) {
          return { ok: false, reason: 'storage_error', message: 'Image storage is unavailable.' }
        }
        if (isVirtualRootId(nodeId)) {
          if (state.rootHome.corrupt || state.rootHome.newerSchemaVersion !== undefined) {
            return { ok: false, reason: 'corrupt_node', message: 'The home page is read-only.' }
          }
          return null
        }
        const node = state.tree.nodes[nodeId]
        if (!node) {
          return { ok: false, reason: 'not_found', message: `Node "${nodeId}" does not exist.` }
        }
        if (node.corrupt || node.newerSchemaVersion !== undefined) {
          return { ok: false, reason: 'corrupt_node', message: `Node "${node.path}" is read-only.` }
        }
        return null
      }

      const rememberAsset = (nodeId: string, path: string) => {
        set((draft) => {
          const list = isVirtualRootId(nodeId)
            ? draft.rootHome.assets
            : draft.tree.nodes[nodeId]?.assets
          if (list && !list.includes(path)) list.push(path)
          if (isVirtualRootId(nodeId)) {
            const rootAssets = (draft.tree.rootAssets ??= [])
            if (!rootAssets.includes(path)) rootAssets.push(path)
          }
        })
      }

      const assetStorageFailure = (error: unknown): AssetOperationResult => ({
        ok: false,
        reason: 'storage_error',
        message: extractErrorMessage(error),
      })

      const loadCanvasIndex = async () => {
        const canvases = deps.storage.loadActiveCanvases
          ? await deps.storage.loadActiveCanvases()
          : []
        return {
          crossLinks: buildCanvasCrossLinksMap(canvases),
          texts: buildCanvasTextsMap(canvases),
        }
      }

      /** Rebuilds the in-memory workspace from storage. */
      const reloadWorkspace = async (now: string, update: (draft: WorkspaceStoreState) => void) => {
        const built = buildTree(await deps.storage.loadEntries(), { generateId })
        if (built.changeset.upserts.length > 0 && !get().isReadOnlyTab) {
          await deps.storage.applyChangeset(built.changeset, { now })
        }
        const index = await loadCanvasIndex()
        set((draft) => {
          draft.tree = castDraft(built.state)
          draft.rootHome = castDraft(buildRootHomeState(built.state))
          draft.canvasCrossLinks = index.crossLinks
          draft.canvasTexts = index.texts
          draft.issues = built.issues
          update(draft as WorkspaceStoreState)
        })
      }

      const finalizeDelete = async () => {
        clearUndoTimer()
        const pending = get().pendingUndoDelete
        if (!pending) return

        const performFinalize = async () => {
          await deps.storage.finalizeSoftDeletes(getNow(), pending.nodeIds)
          set((draft) => {
            draft.pendingUndoDelete = null
          })
        }

        try {
          await performFinalize()
        } catch (error) {
          pendingRetryOp = performFinalize
          await recordStorageFailure('storage_finalize_delete_failed', error)
        }
      }

      const executeTreeMutation = (
        runDomain: (tree: TreeState, now: string) => ReturnType<typeof domainCreateNode>,
      ): Promise<StoreOperationResult> => write(() => mutateTree(runDomain))

      const mutateTree = async (
        runDomain: (tree: TreeState, now: string) => ReturnType<typeof domainCreateNode>,
      ): Promise<StoreOperationResult> => {
        if (get().isReadOnlyTab) {
          return {
            ok: false,
            reason: 'readonly_tab',
            message: 'This tab is read-only because another tab holds write access.',
          }
        }
        if (get().storageError !== null) {
          return {
            ok: false,
            reason: 'storage_error',
            message:
              'Cannot modify workspace while local storage has unsaved changes. Retry saving first.',
          }
        }

        const now = getNow()
        const result = runDomain(get().tree, now)
        if (!result.ok) {
          return {
            ok: false,
            reason: result.reason,
            message: result.message,
          }
        }

        set((draft) => {
          draft.tree = castDraft(result.state)
        })

        try {
          await deps.storage.applyChangeset(result.changeset, { now })
        } catch (error) {
          pendingRetryOp = async () => {
            await deps.storage.applyChangeset(result.changeset, { now })
          }
          await recordStorageFailure('storage_write_failed', error)
        }

        return {
          ok: true,
          nodeId: result.nodeId,
        }
      }

      return {
        hydrated: false,
        tree: { nodes: {}, rootIds: [], rootHasCanvas: false, rootAssets: [], rootExtraFiles: [] },
        rootHome: makeEmptyRootHomeState(),
        canvasCrossLinks: {},
        canvasTexts: {},
        canvasRevisions: {},
        mapFocusId: VIRTUAL_ROOT_ID,
        issues: [],
        pendingUndoDelete: null,
        lastUndoResult: null,
        hasUnsavedChanges: false,
        storageError: null,
        isReadOnlyTab: deps.initialReadOnly ?? false,
        isLockSupported: deps.initialLockSupported ?? true,

        hydrate: async () => {
          const now = getNow()
          try {
            // Finalize any soft-deleted subtrees left behind if previous tab closed within 10s window
            await deps.storage.finalizeSoftDeletes(now)
            pendingRetryOp = null
            await reloadWorkspace(now, (draft) => {
              draft.pendingUndoDelete = null
              draft.lastUndoResult = null
              draft.hydrated = true
              draft.storageError = null
              draft.hasUnsavedChanges = false
            })
          } catch (error) {
            const message = extractErrorMessage(error)
            set((draft) => {
              draft.hydrated = true
              draft.storageError = { code: 'storage_unavailable', message }
            })
          }
        },

        resolvePageTarget: (nodeId: string) => selectPageTarget(get(), nodeId),

        loadPageCanvas: async (nodeId: string): Promise<LoadedPageCanvas> => {
          const revision = get().canvasRevisions[nodeId] ?? 0
          let record = await deps.storage.loadCanvas(nodeId)
          if (record && !record.loaded && record.deletedAt === 0) {
            await remote?.loadCanvas(nodeId)
            record = await deps.storage.loadCanvas(nodeId)
            // Showing it as empty would invite edits that hide the real content.
            if (record && !record.loaded) throw new Error('This page is not downloaded yet.')
          }
          if (!record || record.deletedAt !== 0) {
            return {
              nodeId,
              revision,
              exists: false,
              doc: createEmptyCanvas(),
              corrupt: false,
            }
          }
          return {
            nodeId,
            revision,
            exists: true,
            doc: record.doc ?? createEmptyCanvas(),
            corrupt: record.corrupt,
            ...(record.corruptErrors ? { corruptErrors: record.corruptErrors } : {}),
            ...(record.newerSchemaVersion !== undefined
              ? { newerSchemaVersion: record.newerSchemaVersion }
              : {}),
          }
        },

        savePageCanvas: (nodeId, doc, revision) =>
          write(async (): Promise<StoreOperationResult> => {
            if (get().isReadOnlyTab) {
              return {
                ok: false,
                reason: 'readonly_tab',
                message: 'This tab is read-only because another tab holds write access.',
              }
            }
            if (get().storageError !== null) {
              return {
                ok: false,
                reason: 'storage_error',
                message:
                  'Cannot modify workspace while local storage has unsaved changes. Retry saving first.',
              }
            }

            if (revision !== undefined && revision !== (get().canvasRevisions[nodeId] ?? 0)) {
              return {
                ok: false,
                reason: 'stale_canvas',
                message: 'A newer version of this page arrived from GitHub.',
              }
            }

            let canvasFilePath: string
            if (isVirtualRootId(nodeId)) {
              const rootHome = get().rootHome
              if (rootHome.newerSchemaVersion !== undefined) {
                return {
                  ok: false,
                  reason: 'newer_schema_node',
                  message: `Cannot edit home canvas (uses newer schema v${rootHome.newerSchemaVersion}).`,
                }
              }
              if (rootHome.corrupt) {
                return {
                  ok: false,
                  reason: 'corrupt_node',
                  message: 'Cannot edit corrupt read-only home canvas.',
                }
              }
              canvasFilePath = resolveCanvasFilePath('')
            } else {
              const node = get().tree.nodes[nodeId]
              if (!node) {
                return {
                  ok: false,
                  reason: 'not_found',
                  message: `Node "${nodeId}" does not exist.`,
                }
              }
              if (node.newerSchemaVersion !== undefined) {
                return {
                  ok: false,
                  reason: 'newer_schema_node',
                  message: `Cannot edit canvas for read-only node "${node.path}" (schema v${node.newerSchemaVersion}).`,
                }
              }
              if (node.corrupt) {
                return {
                  ok: false,
                  reason: 'corrupt_node',
                  message: `Cannot edit canvas for corrupt read-only node "${node.path}".`,
                }
              }
              canvasFilePath = resolveCanvasFilePath(node.path)
            }

            const now = getNow()
            const serialized = serializeCanvasJson(doc)
            const changeset: Changeset = {
              upserts: [{ path: canvasFilePath, content: serialized }],
              moves: [],
              deletes: [],
            }

            const extractedTargets = extractKnovitesLinkTargetsFromCanvas(doc)
            const text = flattenCanvasText(doc)
            set((draft) => {
              if (isVirtualRootId(nodeId)) {
                draft.tree.rootHasCanvas = true
                draft.rootHome.hasCanvas = true
              } else if (draft.tree.nodes[nodeId]) {
                draft.tree.nodes[nodeId]!.hasCanvas = true
              }
              if (extractedTargets.length > 0) {
                draft.canvasCrossLinks[nodeId] = extractedTargets
              } else {
                delete draft.canvasCrossLinks[nodeId]
              }
              if (text.length > 0) draft.canvasTexts[nodeId] = text
              else delete draft.canvasTexts[nodeId]
            })

            try {
              await deps.storage.applyChangeset(changeset, { now })
            } catch (error) {
              pendingRetryOp = async () => {
                await deps.storage.applyChangeset(changeset, { now })
              }
              await recordStorageFailure('storage_write_failed', error)
            }

            return {
              ok: true,
              nodeId,
            }
          }),

        loadPageAsset: async (nodeId: string, path: string): Promise<Blob | null> => {
          if (!deps.storage.loadAsset || !ASSET_PATH_REGEX.test(path)) return null
          const local = await deps.storage.loadAsset(nodeId, path)
          if (local || !remote) return local
          await remote.loadAsset(nodeId, path)
          return deps.storage.loadAsset(nodeId, path)
        },

        savePageAsset: async (nodeId, path, blob) => {
          const blocked = guardAssetWrite(nodeId, path)
          if (blocked) return blocked
          try {
            await deps.storage.putAsset!(nodeId, path, blob)
          } catch (error) {
            return assetStorageFailure(error)
          }
          rememberAsset(nodeId, path)
          return { ok: true }
        },

        copyPageAsset: async (fromNodeId, toNodeId, path) => {
          const blocked = guardAssetWrite(toNodeId, path)
          if (blocked) return blocked
          let copied: boolean
          try {
            await get().loadPageAsset(fromNodeId, path)
            copied = await deps.storage.copyAsset!(fromNodeId, toNodeId, path)
          } catch (error) {
            return assetStorageFailure(error)
          }
          if (!copied) {
            return { ok: false, reason: 'not_found', message: 'The source image is missing.' }
          }
          rememberAsset(toNodeId, path)
          return { ok: true }
        },

        createNode: (input) =>
          executeTreeMutation((tree, now) =>
            domainCreateNode(tree, {
              ...input,
              now,
              generateId,
            }),
          ),

        renameNode: async (input) => {
          const rootBlocked = guardNotVirtualRoot(input.nodeId, 'rename')
          if (rootBlocked) return rootBlocked
          return executeTreeMutation((tree, now) =>
            domainRenameNode(tree, {
              ...input,
              now,
            }),
          )
        },

        updateNodeMeta: async (input) => {
          const rootBlocked = guardNotVirtualRoot(input.nodeId, 'update')
          if (rootBlocked) return rootBlocked
          return executeTreeMutation((tree, now) =>
            domainUpdateNodeMeta(tree, {
              ...input,
              now,
            }),
          )
        },

        addNodeLink: async ({ nodeId, to, label }) => {
          const rootBlocked = guardNotVirtualRoot(nodeId, 'update')
          if (rootBlocked) return rootBlocked
          const links = get().tree.nodes[nodeId]?.meta.links ?? []
          if (links.some((link) => link.to === to)) {
            return { ok: false, reason: 'invalid_meta', message: 'This node is already linked.' }
          }
          if (!get().tree.nodes[to]) {
            return { ok: false, reason: 'not_found', message: `Node "${to}" does not exist.` }
          }
          return executeTreeMutation((tree, now) =>
            domainUpdateNodeMeta(tree, {
              nodeId,
              links: [...links, { to, ...(label ? { label } : {}) }],
              now,
            }),
          )
        },

        removeNodeLink: async ({ nodeId, to, label }) => {
          const rootBlocked = guardNotVirtualRoot(nodeId, 'update')
          if (rootBlocked) return rootBlocked
          const links = get().tree.nodes[nodeId]?.meta.links ?? []
          return executeTreeMutation((tree, now) =>
            domainUpdateNodeMeta(tree, {
              nodeId,
              links: links.filter((link) => link.to !== to || link.label !== label),
              now,
            }),
          )
        },

        setMapFocusId: (nodeId) => {
          if (get().mapFocusId === nodeId) return
          set((draft) => {
            draft.mapFocusId = nodeId
          })
        },

        moveNode: async (input) => {
          const rootBlocked = guardNotVirtualRoot(input.nodeId, 'move')
          if (rootBlocked) return rootBlocked
          return executeTreeMutation((tree, now) =>
            domainMoveNode(tree, {
              ...input,
              now,
            }),
          )
        },

        reorderNode: async (input) => {
          const rootBlocked = guardNotVirtualRoot(input.nodeId, 'reorder')
          if (rootBlocked) return rootBlocked
          return executeTreeMutation((tree, now) => {
            const domainInput: ReorderNodeInput =
              'direction' in input
                ? { nodeId: input.nodeId, direction: input.direction, now }
                : { nodeId: input.nodeId, targetIndex: input.targetIndex, now }
            return domainReorderNode(tree, domainInput)
          })
        },

        deleteNode: (nodeId: string) =>
          write(async (): Promise<StoreOperationResult> => {
            const rootBlocked = guardNotVirtualRoot(nodeId, 'delete')
            if (rootBlocked) return rootBlocked
            if (get().isReadOnlyTab) {
              return {
                ok: false,
                reason: 'readonly_tab',
                message: 'This tab is read-only because another tab holds write access.',
              }
            }
            if (get().storageError !== null) {
              return {
                ok: false,
                reason: 'storage_error',
                message:
                  'Cannot modify workspace while local storage has unsaved changes. Retry saving first.',
              }
            }

            if (get().pendingUndoDelete !== null) {
              await finalizeDelete()
              if (get().storageError !== null) {
                return {
                  ok: false,
                  reason: 'storage_error',
                  message:
                    'Cannot modify workspace while local storage has unsaved changes. Retry saving first.',
                }
              }
            }

            const currentTree = get().tree
            const targetNode = currentTree.nodes[nodeId]
            const subtreeIds = targetNode ? collectSubtreeIds(currentTree, nodeId) : []
            const result = domainDeleteNode(currentTree, { nodeId })
            if (!result.ok) {
              return {
                ok: false,
                reason: result.reason,
                message: result.message,
              }
            }

            const now = getNow()
            const title = targetNode?.meta.title ?? ''

            clearUndoTimer()
            set((draft) => {
              draft.tree = castDraft(result.state)
              for (const deletedId of subtreeIds) {
                delete draft.canvasCrossLinks[deletedId]
                delete draft.canvasTexts[deletedId]
              }
              draft.pendingUndoDelete = {
                rootNodeId: nodeId,
                title,
                nodeIds: subtreeIds,
                deletedAt: now,
              }
            })

            try {
              await deps.storage.softDeleteSubtree(subtreeIds, now)
              startUndoTimer()
            } catch (error) {
              pendingRetryOp = async () => {
                await deps.storage.softDeleteSubtree(subtreeIds, now)
                startUndoTimer()
              }
              await recordStorageFailure('storage_soft_delete_failed', error)
            }

            return {
              ok: true,
              nodeId,
            }
          }),

        undoDelete: () =>
          write(async () => {
            if (get().isReadOnlyTab || get().storageError !== null) {
              return false
            }
            const pending = get().pendingUndoDelete
            if (!pending) return false

            clearUndoTimer()
            const performRestore = async () => {
              const now = getNow()
              const restoreResult = await deps.storage.restoreSoftDeletedSubtree(
                pending.nodeIds,
                now,
              )
              await reloadWorkspace(now, (draft) => {
                draft.pendingUndoDelete = null
                draft.lastUndoResult = restoreResult
              })
            }

            try {
              await performRestore()
              return true
            } catch (error) {
              pendingRetryOp = performRestore
              await recordStorageFailure('storage_undo_failed', error)
              return false
            }
          }),

        clearLastUndoResult: () => {
          set((draft) => {
            draft.lastUndoResult = null
          })
        },

        finalizePendingDelete: () => write(finalizeDelete),

        retrySave: async () => {
          if (get().isReadOnlyTab) {
            return false
          }
          if (pendingRetryOp !== null) {
            try {
              await pendingRetryOp()
              pendingRetryOp = null
              set((draft) => {
                draft.storageError = null
                draft.hasUnsavedChanges = false
              })
              return true
            } catch (error) {
              await recordStorageFailure(get().storageError?.code ?? 'storage_retry_failed', error)
              return false
            }
          }

          if (get().storageError !== null) {
            await get().hydrate()
            return get().storageError === null
          }

          return true
        },

        setReadOnlyTab: (readOnly) => {
          set((draft) => {
            draft.isReadOnlyTab = readOnly
          })
        },

        setLockSupported: (supported) => {
          set((draft) => {
            draft.isLockSupported = supported
          })
        },

        takeOverWriterLock: async () => {
          if (deps.onTakeOverWriter) {
            await deps.onTakeOverWriter()
          } else {
            set((draft) => {
              draft.isReadOnlyTab = false
            })
          }
        },

        registerPageFlush: (flush) => {
          pageFlushers.add(flush)
          return () => pageFlushers.delete(flush)
        },

        setRemoteContent: (next) => {
          remote = next
        },

        applyExternal: async (step) => {
          await flushPages()
          while (gate) await gate
          let open = () => {}
          gate = new Promise<void>((resolve) => {
            open = () => {
              gate = null
              resolve()
            }
          })
          try {
            await Promise.allSettled([...writesInFlight])
            if (get().storageError !== null) throw new Error('Local storage has unsaved changes.')
            const { result, changedCanvases } = await step()
            if (changedCanvases !== null) {
              await reloadWorkspace(getNow(), (draft) => {
                for (const id of changedCanvases) {
                  draft.canvasRevisions[id] = (draft.canvasRevisions[id] ?? 0) + 1
                }
              })
            }
            return result
          } finally {
            open()
          }
        },

        reportError: (code, error) => {
          const entry = {
            timestamp: getNow(),
            level: 'error',
            code,
            message: describeError(error),
          } as const
          // Without storage there is no log either; the error itself is already on the screen.
          deps.storage.appendErrorLog(entry).catch(() => {})
        },

        refreshCanvasIndex: async () => {
          const index = await loadCanvasIndex()
          set((draft) => {
            draft.canvasCrossLinks = index.crossLinks
            draft.canvasTexts = index.texts
          })
        },

        applyConflictChoice: async (conflict, choice) => {
          const { nodeId } = conflict
          const kept: StoreOperationResult = { ok: true, nodeId }
          if (conflict.kind === 'deleted-here') {
            return choice === 'mine' ? get().deleteNode(nodeId) : kept
          }
          if (choice === 'mine') return kept
          if (conflict.kind === 'location') {
            return get().moveNode({ nodeId, newParentId: conflict.theirs.parentId })
          }
          if (conflict.kind === 'field') {
            const { field, theirs } = conflict
            return executeTreeMutation((tree, now) =>
              setNodeField(tree, { nodeId, field, value: theirs, now }),
            )
          }
          await flushPages()
          const page = await get().loadPageCanvas(nodeId)
          const doc = applyConflictToCanvas(
            page.doc,
            conflict,
            choice,
            getNow(),
            () => `e_${generateId().slice(-8).toLowerCase()}`,
          )
          const saved = await get().savePageCanvas(nodeId, doc, page.revision)
          if (saved.ok) {
            set((draft) => {
              draft.canvasRevisions[nodeId] = page.revision + 1
            })
          }
          return saved
        },

        dispose: () => {
          clearUndoTimer()
        },
      }
    }),
  )
}
