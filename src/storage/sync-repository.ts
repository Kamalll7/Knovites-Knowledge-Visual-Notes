import { liveQuery } from 'dexie'
import {
  mergeWorkspace,
  scanRepo,
  type LocalAsset,
  type LocalCanvas,
  type LocalNode,
  type LocalSnapshot,
  type MergeConflict,
  type MergeLogEntry,
} from '@/domain/merge'
import { VIRTUAL_ROOT_ID, parseCanvasJson } from '@/domain/schema'
import {
  compareLexicographical,
  isVirtualRootId,
  resolveAssetFilePath,
  resolveCanvasFilePath,
  resolveExtraFilePath,
  resolveNodeFilePath,
} from '@/domain/tree'
import type { KnovitesDatabase } from '@/storage/db'
import { getEffectiveDeletes, loadRootExtraFiles } from '@/storage/repository'
import {
  ROOT_EXTRA_FILES_SETTING_KEY,
  type StoredAssetRecord,
  type StoredCanvasRecord,
  type StoredNodeRecord,
  type SyncStateRecord,
} from '@/storage/types'

const CONNECTION_KEY = 'sync.connection'
const BASE_TREE_KEY = 'sync.baseTree'
const AUTO_SYNC_KEY = 'sync.autoSyncSeconds'
const DEMO_KEY = 'workspace.demo'

/** The token lives only here, in IndexedDB (`FR-ONB-06`). */
export interface SyncConnection {
  readonly owner: string
  readonly repo: string
  readonly branch: string
  readonly token: string
}

export interface SyncBase {
  readonly commitSha: string | null
  readonly lastSyncedAt: string | null
  readonly files: ReadonlyMap<string, string>
  readonly conflicts: readonly MergeConflict[]
}

async function putSetting(db: KnovitesDatabase, key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value, updatedAt: new Date().toISOString() })
}

export async function loadConnection(db: KnovitesDatabase): Promise<SyncConnection | null> {
  const setting = await db.settings.get(CONNECTION_KEY)
  return (setting?.value as SyncConnection | undefined) ?? null
}

/** Repository of the last sync. It stays known after a disconnect that keeps the notes. */
export async function loadSyncedRepo(
  db: KnovitesDatabase,
): Promise<{ repo: string; branch: string } | null> {
  const state = await db.syncState.get('singleton')
  return state?.repo && state.branch ? { repo: state.repo, branch: state.branch } : null
}

export async function saveConnection(
  db: KnovitesDatabase,
  connection: SyncConnection,
): Promise<void> {
  const repo = `${connection.owner}/${connection.repo}`
  await db.transaction('rw', [db.settings, db.syncState], async () => {
    await putSetting(db, CONNECTION_KEY, connection)
    const state = await db.syncState.get('singleton')
    if (state?.repo === repo && state.branch === connection.branch) return
    await db.syncState.put(emptySyncState(repo, connection.branch))
    await db.settings.delete(BASE_TREE_KEY)
  })
}

export async function removeConnection(db: KnovitesDatabase): Promise<void> {
  await db.settings.delete(CONNECTION_KEY)
}

function emptySyncState(repo: string | null, branch: string | null): SyncStateRecord {
  return {
    id: 'singleton',
    repo,
    branch,
    baseCommitSha: null,
    lastSyncedAt: null,
    pendingMerge: null,
  }
}

export async function loadSyncBase(db: KnovitesDatabase): Promise<SyncBase> {
  const [state, tree] = await Promise.all([
    db.syncState.get('singleton'),
    db.settings.get(BASE_TREE_KEY),
  ])
  return {
    commitSha: state?.baseCommitSha ?? null,
    lastSyncedAt: state?.lastSyncedAt ?? null,
    files: new Map(Object.entries((tree?.value as Record<string, string> | undefined) ?? {})),
    conflicts: (state?.pendingMerge as MergeConflict[] | null | undefined) ?? [],
  }
}

async function putSyncBase(
  db: KnovitesDatabase,
  commitSha: string,
  files: ReadonlyMap<string, string>,
  now: string,
  conflicts?: readonly MergeConflict[],
): Promise<void> {
  const state = (await db.syncState.get('singleton')) ?? emptySyncState(null, null)
  await db.syncState.put({
    ...state,
    baseCommitSha: commitSha,
    lastSyncedAt: now,
    ...(conflicts ? { pendingMerge: conflicts.length > 0 ? conflicts : null } : {}),
  })
  await putSetting(db, BASE_TREE_KEY, Object.fromEntries(files))
}

/** Records that the remote was checked and nothing had changed. */
export async function touchLastSynced(db: KnovitesDatabase, now: string): Promise<void> {
  await db.syncState.update('singleton', { lastSyncedAt: now })
}

export async function removeConflicts(
  db: KnovitesDatabase,
  ids: ReadonlySet<string>,
): Promise<void> {
  await db.transaction('rw', db.syncState, async () => {
    const state = await db.syncState.get('singleton')
    const rest = ((state?.pendingMerge as MergeConflict[] | null) ?? []).filter(
      (conflict) => !ids.has(conflict.id),
    )
    await db.syncState.update('singleton', { pendingMerge: rest.length > 0 ? rest : null })
  })
}

// --- Preferences --------------------------------------------------------------------------------

/** Seconds without edits before an automatic sync; `0` turns it off (`FR-SYNC-04`). */
export async function loadAutoSyncSeconds(db: KnovitesDatabase): Promise<number> {
  const value = (await db.settings.get(AUTO_SYNC_KEY))?.value
  return typeof value === 'number' ? value : 30
}

export async function saveAutoSyncSeconds(db: KnovitesDatabase, seconds: number): Promise<void> {
  await putSetting(db, AUTO_SYNC_KEY, seconds)
}

export async function isDemoWorkspace(db: KnovitesDatabase): Promise<boolean> {
  return (await db.settings.get(DEMO_KEY))?.value === true
}

export async function setDemoWorkspace(db: KnovitesDatabase, demo: boolean): Promise<void> {
  if (demo) await putSetting(db, DEMO_KEY, true)
  else await db.settings.delete(DEMO_KEY)
}

// --- Local data as a whole ----------------------------------------------------------------------

export interface LocalDataSummary {
  readonly nodes: number
  readonly demo: boolean
  readonly pending: number
  /** `false` when some content was never downloaded and exists only in the synced repository. */
  readonly complete: boolean
}

export async function summarizeLocalData(db: KnovitesDatabase): Promise<LocalDataSummary> {
  let complete = (await db.canvases.filter((canvas) => !canvas.loaded).count()) === 0
  await db.assets.each((asset) => {
    if (asset.blob === null) complete = false
  })
  const nodes = await db.nodes.count()
  const homeCanvas = await db.canvases.get(VIRTUAL_ROOT_ID)
  return {
    nodes: nodes + (homeCanvas ? 1 : 0),
    demo: await isDemoWorkspace(db),
    pending: (await listPendingFiles(db)).length,
    complete,
  }
}

/** Removes all notes from this device. Device preferences and the connection stay. */
export async function clearLocalData(db: KnovitesDatabase): Promise<void> {
  const tables = [db.nodes, db.canvases, db.assets, db.pendingDeletes, db.syncState, db.blobs]
  await db.transaction('rw', [...tables, db.settings], async () => {
    for (const table of tables) await table.clear()
    await db.settings.bulkDelete([BASE_TREE_KEY, DEMO_KEY, ROOT_EXTRA_FILES_SETTING_KEY])
  })
}

/** Back to a fresh install: notes, connection with token, preferences, and log (`FR-SET-02`). */
export async function eraseEverything(db: KnovitesDatabase): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
  })
}

/** Turns synced notes into new ones, so that they can go to another repository. */
export async function forgetSyncedVersions(db: KnovitesDatabase): Promise<void> {
  const tables = [db.nodes, db.canvases, db.assets, db.pendingDeletes, db.syncState]
  await db.transaction('rw', [...tables, db.settings], async () => {
    await db.nodes.toCollection().modify((node) => {
      Object.assign(node, { basePath: null, baseBlobSha: null, dirty: 1, extraFiles: [] })
      delete node.remoteInvalid
    })
    await db.canvases.toCollection().modify((canvas) => {
      Object.assign(canvas, { basePath: null, baseBlobSha: null, dirty: 1 })
      delete canvas.remoteInvalid
    })
    await db.assets.toCollection().modify({ basePath: null, sha: null, dirty: 1 })
    await db.pendingDeletes.clear()
    await db.syncState.clear()
    await db.settings.bulkDelete([BASE_TREE_KEY, ROOT_EXTRA_FILES_SETTING_KEY])
  })
}

// --- Pull ---------------------------------------------------------------------------------------

export async function loadCachedBlobs(
  db: KnovitesDatabase,
  shas: readonly string[],
): Promise<Map<string, string>> {
  const rows = await db.blobs.bulkGet([...shas])
  return new Map(rows.flatMap((row) => (row ? [[row.sha, row.text] as const] : [])))
}

export async function cacheBlobs(
  db: KnovitesDatabase,
  blobs: ReadonlyArray<{ sha: string; text: string }>,
): Promise<void> {
  await db.blobs.bulkPut([...blobs])
}

const optionalState = (record: StoredNodeRecord | StoredCanvasRecord) => ({
  ...(record.corruptErrors ? { corruptErrors: record.corruptErrors } : {}),
  ...(record.newerSchemaVersion !== undefined
    ? { newerSchemaVersion: record.newerSchemaVersion }
    : {}),
  ...(record.remoteInvalid ? { remoteInvalid: true } : {}),
})

interface SnapshotRows {
  readonly snapshot: LocalSnapshot
  readonly nodes: Map<LocalNode, StoredNodeRecord>
  readonly canvases: Map<LocalCanvas, StoredCanvasRecord>
  /** `true` while a deletion can still be undone; a merge has to wait for it. */
  readonly undoPending: boolean
}

async function readSnapshot(db: KnovitesDatabase): Promise<SnapshotRows> {
  const [nodeRows, canvasRows, pending, rootExtraFiles] = await Promise.all([
    db.nodes.toArray(),
    db.canvases.toArray(),
    db.pendingDeletes.toCollection().primaryKeys(),
    loadRootExtraFiles(db),
  ])
  const assets: LocalAsset[] = []
  let undoPending = false
  // One row at a time: image bytes must not all be in memory together.
  await db.assets.each((row) => {
    if (row.deletedAt !== 0) undoPending = true
    assets.push({
      nodeId: row.nodeId,
      path: row.path,
      sha: row.sha,
      basePath: row.basePath,
      dirty: row.dirty === 1,
      hasBytes: row.blob !== null,
    })
  })
  const nodes = new Map<LocalNode, StoredNodeRecord>()
  for (const row of nodeRows) {
    if (row.deletedAt !== 0) undoPending = true
    const node: LocalNode = {
      id: row.id,
      path: row.path,
      parentId: row.parentId,
      basePath: row.basePath,
      baseSha: row.baseBlobSha,
      dirty: row.dirty === 1,
      raw: row.rawNodeJson,
      meta: row.meta,
      corrupt: row.corrupt,
      ...optionalState(row),
      extraFiles: row.extraFiles,
      hasCanvas: row.hasCanvas,
    }
    nodes.set(node, row)
  }
  const canvases = new Map<LocalCanvas, StoredCanvasRecord>()
  for (const row of canvasRows) {
    if (row.deletedAt !== 0) undoPending = true
    const canvas: LocalCanvas = {
      nodeId: row.nodeId,
      path: row.path,
      basePath: row.basePath,
      baseSha: row.baseBlobSha,
      dirty: row.dirty === 1,
      raw: row.rawJson,
      loaded: row.loaded,
      corrupt: row.corrupt,
      ...optionalState(row),
    }
    canvases.set(canvas, row)
  }
  return {
    snapshot: {
      nodes: [...nodes.keys()],
      canvases: [...canvases.keys()],
      assets,
      pendingDeletes: new Set(pending),
      rootExtraFiles,
    },
    nodes,
    canvases,
    undoPending,
  }
}

function toCanvasRow(canvas: LocalCanvas): StoredCanvasRecord {
  const parsed = canvas.loaded && !canvas.corrupt ? parseCanvasJson(canvas.raw) : null
  return {
    nodeId: canvas.nodeId,
    path: canvas.path,
    basePath: canvas.basePath,
    doc: parsed?.status === 'ok' ? parsed.data : null,
    rawJson: canvas.raw,
    baseBlobSha: canvas.baseSha,
    dirty: canvas.dirty ? 1 : 0,
    loaded: canvas.loaded,
    corrupt: canvas.corrupt,
    ...(canvas.corruptErrors ? { corruptErrors: canvas.corruptErrors } : {}),
    ...(canvas.newerSchemaVersion !== undefined
      ? { newerSchemaVersion: canvas.newerSchemaVersion }
      : {}),
    ...(canvas.remoteInvalid ? { remoteInvalid: true } : {}),
    deletedAt: 0,
  }
}

function toNodeRow(node: LocalNode): StoredNodeRecord {
  return {
    id: node.id,
    path: node.path,
    basePath: node.basePath,
    parentId: node.parentId,
    meta: node.meta,
    rawNodeJson: node.raw,
    baseBlobSha: node.baseSha,
    dirty: node.dirty ? 1 : 0,
    corrupt: node.corrupt,
    ...(node.corruptErrors ? { corruptErrors: node.corruptErrors } : {}),
    ...(node.newerSchemaVersion !== undefined
      ? { newerSchemaVersion: node.newerSchemaVersion }
      : {}),
    ...(node.remoteInvalid ? { remoteInvalid: true } : {}),
    extraFiles: [...node.extraFiles],
    hasCanvas: node.hasCanvas,
    deletedAt: 0,
  }
}

export type MergeRemoteResult =
  | { readonly status: 'missing'; readonly shas: readonly string[] }
  | { readonly status: 'undo-pending' }
  | {
      readonly status: 'merged'
      readonly conflicts: readonly MergeConflict[]
      readonly log: readonly MergeLogEntry[]
      /** Whether anything the user can see is different now. */
      readonly changed: boolean
      readonly changedCanvases: readonly string[]
    }

/**
 * Merges a remote commit into the local data. Reading, merging, and writing happen in one
 * transaction, so an edit made while blobs were downloading can never be overwritten.
 */
export async function mergeRemote(
  db: KnovitesDatabase,
  remote: { readonly commitSha: string; readonly files: ReadonlyMap<string, string> },
  texts: ReadonlyMap<string, string>,
  now: string,
): Promise<MergeRemoteResult> {
  const tables = [
    db.nodes,
    db.canvases,
    db.assets,
    db.pendingDeletes,
    db.settings,
    db.syncState,
    db.blobs,
  ]
  return db.transaction('rw', tables, async (): Promise<MergeRemoteResult> => {
    const { snapshot, nodes, canvases, undoPending } = await readSnapshot(db)
    if (undoPending) return { status: 'undo-pending' }
    const base = await loadSyncBase(db)
    // Unedited records hold exactly the text of their base blob.
    const known = new Map<string, string>()
    for (const record of [...snapshot.nodes, ...snapshot.canvases.filter((c) => c.loaded)]) {
      if (!record.dirty && record.baseSha !== null) known.set(record.baseSha, record.raw)
    }
    const result = mergeWorkspace({
      local: snapshot,
      base: base.files,
      remote: remote.files,
      readText: (sha) => texts.get(sha) ?? known.get(sha),
    })
    if (result.status === 'missing') return result

    const { workspace } = result
    const keptNodes = new Set(workspace.nodes)
    const keptCanvases = new Set(workspace.canvases)
    const keptAssets = new Set(workspace.assets)
    const nodeIds = new Set(workspace.nodes.map((node) => node.id))
    const canvasIds = new Set(workspace.canvases.map((canvas) => canvas.nodeId))
    const assetKeys = new Set(workspace.assets.map((asset) => `${asset.nodeId}/${asset.path}`))

    const putNodes = workspace.nodes.filter((node) => !nodes.has(node))
    const putCanvases = workspace.canvases.filter((canvas) => !canvases.has(canvas))
    const oldAssets = new Set(snapshot.assets)
    const putAssets = workspace.assets.filter((asset) => !oldAssets.has(asset))
    const goneNodes = snapshot.nodes.filter((n) => !keptNodes.has(n) && !nodeIds.has(n.id))
    const goneCanvases = snapshot.canvases.filter(
      (c) => !keptCanvases.has(c) && !canvasIds.has(c.nodeId),
    )
    const goneAssets = snapshot.assets.filter(
      (a) => !keptAssets.has(a) && !assetKeys.has(`${a.nodeId}/${a.path}`),
    )

    await db.nodes.bulkDelete(goneNodes.map((node) => node.id))
    await db.nodes.bulkPut(putNodes.map(toNodeRow))
    await db.canvases.bulkDelete(goneCanvases.map((canvas) => canvas.nodeId))
    await db.canvases.bulkPut(putCanvases.map(toCanvasRow))
    for (const asset of goneAssets) await db.assets.delete([asset.nodeId, asset.path])
    for (const asset of putAssets) {
      const before = await db.assets.get([asset.nodeId, asset.path])
      await db.assets.put({
        nodeId: asset.nodeId,
        path: asset.path,
        basePath: asset.basePath,
        sha: asset.sha,
        dirty: asset.dirty ? 1 : 0,
        blob: before?.blob ?? null,
        deletedAt: 0,
      })
    }
    const keptDeletes = new Set(workspace.pendingDeletes)
    await db.pendingDeletes.bulkDelete(
      [...snapshot.pendingDeletes].filter((path) => !keptDeletes.has(path)),
    )
    await putSetting(db, ROOT_EXTRA_FILES_SETTING_KEY, workspace.rootExtraFiles)
    await putSyncBase(db, remote.commitSha, remote.files, now, workspace.conflicts)
    await db.blobs.clear()

    const previous = new Map(snapshot.nodes.map((node) => [node.id, node]))
    const previousCanvas = new Map(snapshot.canvases.map((canvas) => [canvas.nodeId, canvas]))
    const changedCanvases = [
      ...goneCanvases.map((canvas) => canvas.nodeId),
      ...putCanvases
        .filter((canvas) => {
          const before = previousCanvas.get(canvas.nodeId)
          return before?.raw !== canvas.raw || before.baseSha !== canvas.baseSha
        })
        .map((canvas) => canvas.nodeId),
    ]
    return {
      status: 'merged',
      conflicts: workspace.conflicts,
      log: workspace.log,
      changedCanvases,
      changed:
        changedCanvases.length > 0 ||
        goneNodes.length > 0 ||
        putNodes.some((node) => {
          const before = previous.get(node.id)
          return before?.raw !== node.raw || before.path !== node.path
        }),
    }
  })
}

// --- Content on demand --------------------------------------------------------------------------

/** Canvases whose content is still only on GitHub. */
export async function listUnloadedCanvases(
  db: KnovitesDatabase,
): Promise<Array<{ nodeId: string; sha: string }>> {
  const rows = await db.canvases
    .filter((canvas) => !canvas.loaded && canvas.baseBlobSha !== null && canvas.deletedAt === 0)
    .toArray()
  return rows.map((row) => ({ nodeId: row.nodeId, sha: row.baseBlobSha! }))
}

export async function getUnloadedCanvasSha(
  db: KnovitesDatabase,
  nodeId: string,
): Promise<string | null> {
  const row = await db.canvases.get(nodeId)
  return row && !row.loaded ? row.baseBlobSha : null
}

export async function storeCanvasText(
  db: KnovitesDatabase,
  nodeId: string,
  sha: string,
  raw: string,
): Promise<void> {
  await db.transaction('rw', db.canvases, async () => {
    const row = await db.canvases.get(nodeId)
    // A pull or an edit may have replaced the record while the text was downloading.
    if (!row || row.loaded || row.baseBlobSha !== sha) return
    const parsed = parseCanvasJson(raw)
    await db.canvases.put({
      ...row,
      rawJson: raw,
      doc: parsed.status === 'ok' ? parsed.data : null,
      loaded: true,
      corrupt: parsed.status !== 'ok',
      ...(parsed.status === 'corrupt' ? { corruptErrors: parsed.errors } : {}),
      ...(parsed.status === 'newer-schema' ? { newerSchemaVersion: parsed.schemaVersion } : {}),
    })
  })
}

export async function getMissingAssetSha(
  db: KnovitesDatabase,
  nodeId: string,
  path: string,
): Promise<string | null> {
  const row = await db.assets.get([nodeId, path])
  return row && row.blob === null ? row.sha : null
}

export async function storeAssetBytes(
  db: KnovitesDatabase,
  nodeId: string,
  path: string,
  sha: string,
  bytes: Uint8Array,
): Promise<void> {
  await db.transaction('rw', db.assets, async () => {
    const row = await db.assets.get([nodeId, path])
    if (row && row.blob === null && row.sha === sha) await db.assets.put({ ...row, blob: bytes })
  })
}

// --- Push ---------------------------------------------------------------------------------------

export interface PendingFile {
  readonly path: string
  readonly change: 'write' | 'delete'
}

async function dirtyRows(db: KnovitesDatabase) {
  const [nodes, canvases, assetKeys] = await Promise.all([
    db.nodes.where('dirty').equals(1).toArray(),
    db.canvases.where('dirty').equals(1).toArray(),
    db.assets.where('dirty').equals(1).primaryKeys(),
  ])
  return { nodes, canvases, assetKeys }
}

const canvasFile = (canvas: Pick<StoredCanvasRecord, 'nodeId' | 'path'>) =>
  resolveCanvasFilePath(isVirtualRootId(canvas.nodeId) ? '' : canvas.path)

/** Files that differ from the last synced commit, for the sync panel (`FR-SYNC-01`). */
export async function listPendingFiles(db: KnovitesDatabase): Promise<PendingFile[]> {
  const [{ nodes, canvases, assetKeys }, deletes] = await Promise.all([
    dirtyRows(db),
    getEffectiveDeletes(db),
  ])
  const files: PendingFile[] = []
  const write = (path: string) => files.push({ path, change: 'write' })
  for (const node of nodes) if (node.deletedAt === 0) write(resolveNodeFilePath(node.path))
  for (const canvas of canvases) if (canvas.deletedAt === 0) write(canvasFile(canvas))
  const owners = await ownerPaths(db, assetKeys)
  for (const [nodeId, path] of assetKeys) {
    const owner = owners.get(nodeId)
    if (owner !== undefined) write(resolveAssetFilePath(owner, path))
  }
  for (const { path } of deletes) files.push({ path, change: 'delete' })
  return files.sort((a, b) => compareLexicographical(a.path, b.path))
}

async function ownerPaths(
  db: KnovitesDatabase,
  assetKeys: ReadonlyArray<readonly [string, string]>,
): Promise<Map<string, string>> {
  const ids = [...new Set(assetKeys.map(([nodeId]) => nodeId))].filter((id) => !isVirtualRootId(id))
  const rows = await db.nodes.bulkGet(ids)
  return new Map([
    [VIRTUAL_ROOT_ID as string, ''],
    ...rows.flatMap((row) => (row && row.deletedAt === 0 ? [[row.id, row.path] as const] : [])),
  ])
}

/** Calls back now and after every local change that could affect the pending files. */
export function watchPendingFiles(
  db: KnovitesDatabase,
  onChange: (files: PendingFile[]) => void,
): () => void {
  const subscription = liveQuery(() => listPendingFiles(db)).subscribe({
    next: onChange,
    // A closed or broken database is reported by the workspace store already.
    error: () => {},
  })
  return () => subscription.unsubscribe()
}

type PushSource =
  | { readonly kind: 'node'; readonly nodeId: string; readonly raw: string }
  | { readonly kind: 'canvas'; readonly nodeId: string; readonly raw: string }
  | { readonly kind: 'asset'; readonly nodeId: string; readonly assetPath: string }

export interface PushFile {
  readonly path: string
  readonly source: PushSource
  /** Known blob SHA of unchanged content that only moves; `null` when it has to be computed. */
  readonly sha: string | null
  readonly text: string | null
  /** Local edits that this push cannot send, because GitHub holds an invalid file there. */
  readonly keepsEdits: boolean
}

export interface PushSnapshot {
  readonly files: readonly PushFile[]
  /** Unknown files that move together with their node folder. */
  readonly extras: ReadonlyArray<{ readonly path: string; readonly sha: string }>
  readonly deletes: readonly string[]
  readonly pendingDeletes: ReadonlyArray<{ readonly path: string; readonly deletedAt: string }>
  readonly titles: ReadonlyMap<string, string>
}

/** Collects one push cycle (`FR-SYNC-03` step 1), or `null` while a deletion can be undone. */
export async function readPushSnapshot(
  db: KnovitesDatabase,
  base: ReadonlyMap<string, string>,
): Promise<PushSnapshot | null> {
  const tables = [db.nodes, db.canvases, db.assets, db.pendingDeletes, db.settings]
  return db.transaction('r', tables, async (): Promise<PushSnapshot | null> => {
    for (const table of [db.nodes, db.canvases, db.assets] as const) {
      if ((await table.where('deletedAt').above(0).count()) > 0) return null
    }
    const allNodes = await db.nodes.toArray()
    const { canvases, assetKeys } = await dirtyRows(db)
    const pendingDeletes = await db.pendingDeletes.toArray()
    const files: PushFile[] = []
    /** Old places of files that are somewhere else now. */
    const movedFrom = new Set<string>()
    const extras: Array<{ path: string; sha: string }> = []
    const active = new Set<string>()

    const canvasRows = await db.canvases.toCollection().primaryKeys()
    const canvasOwners = new Set<string>(canvasRows)
    const allAssetKeys = await db.assets.toCollection().primaryKeys()
    const pathById = new Map<string, string>([[VIRTUAL_ROOT_ID, '']])
    for (const node of allNodes) {
      pathById.set(node.id, node.path)
      active.add(resolveNodeFilePath(node.path))
    }
    for (const id of canvasOwners) {
      const path = pathById.get(id)
      if (path !== undefined) active.add(resolveCanvasFilePath(path))
    }
    for (const [nodeId, path] of allAssetKeys) {
      const owner = pathById.get(nodeId)
      if (owner !== undefined) active.add(resolveAssetFilePath(owner, path))
    }

    const movedNodes = allNodes.filter((n) => n.basePath !== null && n.basePath !== n.path)
    const baseFolders = movedNodes.length > 0 ? scanRepo(base).nodes : null
    for (const node of allNodes) {
      const moved = node.basePath !== null && node.basePath !== node.path
      if (moved) {
        movedFrom.add(resolveNodeFilePath(node.basePath!))
        for (const [name, sha] of baseFolders?.get(node.basePath!)?.extras ?? []) {
          extras.push({ path: resolveExtraFilePath(node.path, name), sha })
          active.add(resolveExtraFilePath(node.path, name))
          movedFrom.add(resolveExtraFilePath(node.basePath!, name))
        }
      }
      if (node.dirty !== 1 && !moved) continue
      const keepsEdits = node.remoteInvalid === true
      // An unreadable file can move with its folder, but its content is never replaced.
      const readOnly = node.corrupt || keepsEdits
      if (readOnly && (node.baseBlobSha === null || (keepsEdits && !moved))) continue
      files.push({
        path: resolveNodeFilePath(node.path),
        source: { kind: 'node', nodeId: node.id, raw: node.rawNodeJson },
        sha: readOnly ? node.baseBlobSha : null,
        text: readOnly ? null : node.rawNodeJson,
        keepsEdits,
      })
    }
    for (const canvas of canvases) {
      if (!pathById.has(canvas.nodeId)) continue
      const moved = canvas.basePath !== null && canvas.basePath !== canvas.path
      if (moved) movedFrom.add(resolveCanvasFilePath(canvas.basePath!))
      const keepsEdits = canvas.remoteInvalid === true
      const keepContent = canvas.corrupt || keepsEdits || !canvas.loaded
      if (keepContent && (canvas.baseBlobSha === null || (keepsEdits && !moved))) continue
      files.push({
        path: canvasFile(canvas),
        source: { kind: 'canvas', nodeId: canvas.nodeId, raw: canvas.rawJson },
        sha: keepContent ? canvas.baseBlobSha : null,
        text: keepContent ? null : canvas.rawJson,
        keepsEdits,
      })
    }
    for (const [nodeId, assetPath] of assetKeys) {
      const owner = pathById.get(nodeId)
      const row = await db.assets.get([nodeId, assetPath])
      if (owner === undefined || !row) continue
      const path = resolveAssetFilePath(owner, assetPath)
      if (row.basePath !== null && row.basePath !== path) movedFrom.add(row.basePath)
      files.push({
        path,
        source: { kind: 'asset', nodeId, assetPath },
        sha: row.sha,
        text: null,
        keepsEdits: false,
      })
    }

    // GitHub rejects the whole tree when a deleted path does not exist (spike S1).
    const deletes = [...new Set([...pendingDeletes.map((entry) => entry.path), ...movedFrom])]
      .filter((path) => base.has(path) && !active.has(path))
      .sort(compareLexicographical)
    return {
      files,
      extras,
      deletes,
      pendingDeletes: pendingDeletes.map(({ path, deletedAt }) => ({ path, deletedAt })),
      titles: new Map(allNodes.map((node) => [node.path, node.meta.title])),
    }
  })
}

export async function readAssetBytes(
  db: KnovitesDatabase,
  nodeId: string,
  path: string,
): Promise<Uint8Array | null> {
  const row = await db.assets.get([nodeId, path])
  if (!row?.blob) return null
  if (row.blob instanceof Blob) return new Uint8Array(await row.blob.arrayBuffer())
  return Uint8Array.from(row.blob)
}

/**
 * Bookkeeping after a push (`FR-SYNC-03` step 8). Records edited, moved, or deleted while the push
 * was running stay pending, now relative to the pushed commit.
 */
export async function markPushed(
  db: KnovitesDatabase,
  push: {
    readonly commitSha: string
    readonly files: ReadonlyMap<string, string>
    readonly pushed: ReadonlyArray<{ readonly file: PushFile; readonly sha: string }>
    readonly pendingDeletes: PushSnapshot['pendingDeletes']
    readonly now: string
  },
): Promise<void> {
  const tables = [db.nodes, db.canvases, db.assets, db.pendingDeletes, db.syncState, db.settings]
  await db.transaction('rw', tables, async () => {
    for (const { path, deletedAt } of push.pendingDeletes) {
      const entry = await db.pendingDeletes.get(path)
      if (entry?.deletedAt === deletedAt) await db.pendingDeletes.delete(path)
    }
    for (const { file, sha } of push.pushed) {
      const { source } = file
      let gone = false
      if (source.kind === 'node') {
        const row = await db.nodes.get(source.nodeId)
        const same =
          !file.keepsEdits &&
          row?.rawNodeJson === source.raw &&
          resolveNodeFilePath(row.path) === file.path
        const basePath = file.path.slice(0, -'/node.json'.length)
        if (row) {
          await db.nodes.put({ ...row, basePath, baseBlobSha: sha, dirty: same ? 0 : 1 })
        } else gone = true
      } else if (source.kind === 'canvas') {
        const row = await db.canvases.get(source.nodeId)
        const same =
          !file.keepsEdits && row?.rawJson === source.raw && canvasFile(row) === file.path
        const basePath =
          file.path === 'canvas.json' ? '' : file.path.slice(0, -'/canvas.json'.length)
        if (row) {
          await db.canvases.put({ ...row, basePath, baseBlobSha: sha, dirty: same ? 0 : 1 })
        } else gone = true
      } else {
        const row: StoredAssetRecord | undefined = await db.assets.get([
          source.nodeId,
          source.assetPath,
        ])
        const owner = isVirtualRootId(source.nodeId)
          ? ''
          : (await db.nodes.get(source.nodeId))?.path
        if (row && owner !== undefined) {
          const same = resolveAssetFilePath(owner, row.path) === file.path
          await db.assets.put({ ...row, basePath: file.path, sha, dirty: same ? 0 : 1 })
        } else gone = true
      }
      if (gone) {
        await db.pendingDeletes.put({ path: file.path, baseBlobSha: sha, deletedAt: push.now })
      }
    }
    await putSyncBase(db, push.commitSha, push.files, push.now)
  })
}
