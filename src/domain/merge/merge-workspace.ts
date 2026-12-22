import {
  VIRTUAL_ROOT_ID,
  parseCanvasJson,
  parseNodeJson,
  type CanvasElement,
  type CanvasJson,
  type NodeJson,
} from '@/domain/schema'
import { serializeCanvasJson, serializeNodeJson } from '@/domain/serialize'
import { compareLexicographical, deriveNodePath, resolveUniqueSlug } from '@/domain/tree'
import type {
  LocalAsset,
  LocalCanvas,
  LocalNode,
  LocalSnapshot,
} from '@/domain/merge/local-snapshot'
import { mergeCanvas } from '@/domain/merge/merge-canvas'
import { mergeNode, type NodeConflictField } from '@/domain/merge/merge-node'
import {
  folderFiles,
  lastSegment,
  parentFolder,
  scanRepo,
  type RepoFiles,
  type RepoFolder,
} from '@/domain/merge/scan-repo'

/**
 * A decision for the user (`FR-CNF-02`, `FR-CNF-04`). The merged workspace already holds the
 * local version, or for `deleted-here` the version from GitHub, so nothing is lost meanwhile.
 */
export type MergeConflict = { readonly id: string; readonly nodeId: string } & (
  | {
      readonly kind: 'element'
      readonly elementId: string
      readonly fields: readonly string[]
      readonly mine: CanvasElement | null
      readonly theirs: CanvasElement | null
    }
  | {
      readonly kind: 'field'
      readonly field: NodeConflictField
      readonly mine: unknown
      readonly theirs: unknown
    }
  | {
      readonly kind: 'location'
      readonly mine: { readonly parentId: string | null }
      readonly theirs: { readonly parentId: string | null; readonly order: string }
    }
  /** Deleted here, changed on GitHub. It is back until the user confirms the deletion. */
  | { readonly kind: 'deleted-here' }
)

export type MergeLogCode =
  | 'merged'
  | 'kept-local-node'
  | 'renamed-folder'
  | 'repaired-duplicate-id'
  | 'broke-cycle'
  | 'invalid-remote-file'

export interface MergeLogEntry {
  readonly code: MergeLogCode
  readonly path: string
}

export interface MergedWorkspace {
  readonly nodes: readonly LocalNode[]
  readonly canvases: readonly LocalCanvas[]
  readonly assets: readonly LocalAsset[]
  readonly pendingDeletes: readonly string[]
  readonly rootExtraFiles: readonly string[]
  readonly conflicts: readonly MergeConflict[]
  readonly log: readonly MergeLogEntry[]
}

export type MergeWorkspaceResult =
  /** These blobs are needed first. More can follow once they are known. */
  | { readonly status: 'missing'; readonly shas: readonly string[] }
  | { readonly status: 'merged'; readonly workspace: MergedWorkspace }

export interface MergeWorkspaceInput {
  readonly local: LocalSnapshot
  /** Files of the last synced commit; empty before the first sync. */
  readonly base: RepoFiles
  readonly remote: RepoFiles
  /** Text of a blob, `undefined` when it is not downloaded yet. */
  readonly readText: (sha: string) => string | undefined
}

interface RemoteNode {
  readonly id: string
  readonly folder: RepoFolder
  /** Differs from the file's own ID when that one is used twice (`docs/data-format.md` §5.3). */
  readonly repaired: boolean
}

interface Place {
  readonly parentId: string | null
  readonly slug: string
}

interface Draft {
  readonly id: string
  readonly local: LocalNode | null
  readonly base: RepoFolder | null
  readonly remote: RemoteNode | null
  place: Place
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Stable characters from a text, so that two devices derive the same ID on their own. */
function hashChars(text: string, length: number): string {
  let out = ''
  for (let i = 0; i < length; i += 1) {
    let h = 2166136261 ^ i
    for (let c = 0; c < text.length; c += 1) h = Math.imul(h ^ text.charCodeAt(c), 16777619)
    h ^= h >>> 15
    h = Math.imul(h, 2246822519)
    out += CROCKFORD[(h ^ (h >>> 13)) & 31]
  }
  return out
}

function repairedId(id: string, path: string): string {
  return id.slice(0, 10) + hashChars(`${id}:${path}`, 16)
}

/** Database key of a node whose own ID cannot be read. */
function placeholderId(path: string): string {
  return `07INVALID0000000${hashChars(path, 10)}`
}

function placeholderMeta(id: string): NodeJson {
  return {
    schema: 1,
    id,
    title: '',
    type: 'concept',
    status: 'none',
    tags: [],
    order: 'a0',
    color: null,
    links: [],
    createdAt: '1970-01-01T00:00:00Z',
    updatedAt: '1970-01-01T00:00:00Z',
  }
}

function sameFiles(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  return a.size === b.size && [...a].every(([path, sha]) => b.get(path) === sha)
}

function sameFolderContent(a: RepoFolder, b: RepoFolder): boolean {
  return (
    a.nodeSha === b.nodeSha &&
    a.canvasSha === b.canvasSha &&
    sameFiles(a.assets, b.assets) &&
    sameFiles(a.extras, b.extras)
  )
}

function referencedAssets(doc: CanvasJson | null): Set<string> {
  const out = new Set<string>()
  for (const el of Object.values(doc?.elements ?? {})) if (el.type === 'image') out.add(el.asset)
  return out
}

function parseCanvas(raw: string): CanvasJson | null {
  const parsed = parseCanvasJson(raw)
  return parsed.status === 'ok' ? parsed.data : null
}

/** Read-only state for a file that this version of the app cannot use (§5.7). */
function invalidState(
  parsed: ReturnType<typeof parseNodeJson> | ReturnType<typeof parseCanvasJson>,
): Pick<LocalNode, 'corrupt' | 'corruptErrors' | 'newerSchemaVersion'> {
  if (parsed.status === 'corrupt') return { corrupt: true, corruptErrors: parsed.errors }
  if (parsed.status === 'newer-schema') {
    return { corrupt: true, newerSchemaVersion: parsed.schemaVersion }
  }
  return { corrupt: false }
}

/** Keeps the old object when nothing changed, so the caller can skip writing it. */
function reuse<T extends object>(before: T | null | undefined, after: T): T {
  if (!before) return after
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof T>
  for (const key of keys) {
    const [a, b] = [before[key], after[key]]
    if (Object.is(a, b)) continue
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      if (a.every((item, i) => Object.is(item, b[i]))) continue
    }
    return after
  }
  return before
}

/**
 * Brings a new remote commit into the local workspace (`FR-SYNC-05`, `FR-CNF-04`). Nodes are
 * matched by ID, not by path, so a node moved on one side and edited on the other still merges.
 * Afterwards the remote commit is the new base, and whatever differs from it is dirty.
 *
 * Pure: when a file's content is needed that `readText` does not have, it returns the list.
 */
export function mergeWorkspace(input: MergeWorkspaceInput): MergeWorkspaceResult {
  const { local } = input
  const missing = new Set<string>()
  const read = (sha: string): string | undefined => {
    const text = input.readText(sha)
    if (text === undefined) missing.add(sha)
    return text
  }
  const giveUp = (): MergeWorkspaceResult => ({ status: 'missing', shas: [...missing] })

  const base = scanRepo(input.base)
  const remote = scanRepo(input.remote)
  const conflicts: MergeConflict[] = []
  const log: MergeLogEntry[] = []

  const localById = new Map(local.nodes.map((node) => [node.id, node]))
  const localByBasePath = new Map<string, LocalNode>()
  for (const node of local.nodes) {
    if (node.basePath !== null) localByBasePath.set(node.basePath, node)
  }
  const canvasByNode = new Map(local.canvases.map((canvas) => [canvas.nodeId, canvas]))
  const assetsByNode = new Map<string, LocalAsset[]>()
  for (const asset of local.assets) {
    const list = assetsByNode.get(asset.nodeId)
    if (list) list.push(asset)
    else assetsByNode.set(asset.nodeId, [asset])
  }

  // --- 1. Who is who: IDs of the folders in both commits --------------------------------------

  const deletedHere = (path: string) =>
    !localByBasePath.has(path) && local.pendingDeletes.has(`${path}/node.json`)

  const readId = (sha: string): string | null | undefined => {
    const text = read(sha)
    if (text === undefined) return undefined
    const parsed = parseNodeJson(text)
    return parsed.status === 'ok' ? parsed.data.id : null
  }

  /** Folders of the base commit whose node was deleted here, by ID. */
  const deletedBase = new Map<string, RepoFolder>()
  const deletedBaseIds = new Map<string, string>()
  for (const [path, folder] of base.nodes) {
    if (!deletedHere(path)) continue
    // An untouched folder stays deleted; its ID is only needed if something else depends on it.
    if (remote.nodes.get(path)?.nodeSha === folder.nodeSha) continue
    const id = readId(folder.nodeSha!)
    if (!id) continue
    deletedBase.set(id, folder)
    deletedBaseIds.set(path, id)
  }

  const remoteById = new Map<string, RemoteNode>()
  const remoteIdByPath = new Map<string, string>()
  /** Deleted here and untouched on GitHub, unless a node that stays needs them. */
  const stillDeleted = new Map<string, RepoFolder>()
  const addRemote = (id: string, folder: RepoFolder, repaired: boolean) => {
    remoteById.set(id, { id, folder, repaired })
    remoteIdByPath.set(folder.path, id)
  }
  const unreadable: RepoFolder[] = []
  for (const [path, folder] of remote.nodes) {
    let id: string | null | undefined
    if (base.nodes.get(path)?.nodeSha === folder.nodeSha) {
      id = localByBasePath.get(path)?.id
      if (id === undefined && deletedHere(path)) {
        stillDeleted.set(path, folder)
        continue
      }
    }
    id ??= readId(folder.nodeSha!)
    if (id === undefined) continue
    if (id === null) {
      unreadable.push(folder)
    } else if (remoteById.has(id)) {
      addRemote(repairedId(id, path), folder, true)
      log.push({ code: 'repaired-duplicate-id', path })
    } else {
      addRemote(id, folder, false)
    }
  }
  if (missing.size > 0) return giveUp()
  for (const folder of unreadable) {
    // Same folder as before, so most likely still the same node: its children keep their parent.
    const known = localByBasePath.get(folder.path)?.id
    const id = known && !remoteById.has(known) ? known : placeholderId(folder.path)
    addRemote(id, folder, false)
  }

  const baseFolderOf = (id: string): RepoFolder | null => {
    const path = localById.get(id)?.basePath
    if (path !== undefined && path !== null) return base.nodes.get(path) ?? null
    return deletedBase.get(id) ?? null
  }

  // --- 2. Which nodes stay, and where ---------------------------------------------------------

  const drafts = new Map<string, Draft>()
  const droppedLocal = new Map<string, LocalNode>()

  /** Stands for a parent that is still deleted here, until it turns out to be needed. */
  const deletedKey = (path: string) => `deleted:${path}`
  const remotePlace = (folder: RepoFolder): Place => {
    const parent = parentFolder(folder.path)
    return {
      parentId:
        parent === ''
          ? null
          : stillDeleted.has(parent)
            ? deletedKey(parent)
            : (remoteIdByPath.get(parent) ?? null),
      slug: lastSegment(folder.path),
    }
  }
  const baseParentId = (path: string): string | null => {
    const parent = parentFolder(path)
    if (parent === '') return null
    const known = localByBasePath.get(parent)?.id ?? deletedBaseIds.get(parent)
    return known ?? remoteIdByPath.get(parent) ?? deletedKey(parent)
  }

  const keepLocal = (node: LocalNode) => {
    drafts.set(node.id, {
      id: node.id,
      local: node,
      base: null,
      remote: null,
      place: { parentId: node.parentId, slug: lastSegment(node.path) },
    })
  }

  const hasLocalEdits = (node: LocalNode) =>
    node.dirty ||
    canvasByNode.get(node.id)?.dirty === true ||
    (assetsByNode.get(node.id) ?? []).some((asset) => asset.dirty)

  const restoreDeleted = (path: string): boolean => {
    // Bring back everything that was deleted together, not only the folder that needs it.
    let top = path
    while (stillDeleted.has(parentFolder(top))) top = parentFolder(top)
    const folders = [...stillDeleted.values()].filter(
      (folder) => folder.path === top || folder.path.startsWith(`${top}/`),
    )
    for (const folder of folders) {
      const id = readId(folder.nodeSha!)
      if (id === undefined) continue
      stillDeleted.delete(folder.path)
      const unique = id !== null && !remoteById.has(id) ? id : placeholderId(folder.path)
      addRemote(unique, folder, false)
    }
    if (missing.size > 0) return false
    for (const folder of folders) {
      const id = remoteIdByPath.get(folder.path)!
      const existing = localById.get(id)
      if (existing) continue
      drafts.set(id, {
        id,
        local: null,
        base: base.nodes.get(folder.path) ?? null,
        remote: remoteById.get(id)!,
        place: remotePlace(folder),
      })
    }
    const topId = remoteIdByPath.get(top)!
    conflicts.push({ id: `${topId}:deleted`, nodeId: topId, kind: 'deleted-here' })
    return true
  }

  for (const [path, folder] of [...stillDeleted]) {
    if (!stillDeleted.has(path)) continue
    if (!sameFolderContent(base.nodes.get(path)!, folder) && !restoreDeleted(path)) return giveUp()
  }

  for (const node of local.nodes) {
    const other = remoteById.get(node.id)
    const before = baseFolderOf(node.id)
    if (!other) {
      // Deleted on GitHub: gone here too, unless it has local edits (`FR-CNF-04`).
      if (before === null) keepLocal(node)
      else if (hasLocalEdits(node)) {
        keepLocal(node)
        log.push({ code: 'kept-local-node', path: node.path })
      } else droppedLocal.set(node.id, node)
      continue
    }
    const mine: Place = { parentId: node.parentId, slug: lastSegment(node.path) }
    const theirs = remotePlace(other.folder)
    let place = mine
    if (before) {
      const oldParentId = baseParentId(before.path)
      const slug = lastSegment(before.path)
      const moved = (p: Place) => p.parentId !== oldParentId || p.slug !== slug
      if (!moved(mine)) place = theirs
      else if (moved(theirs) && mine.parentId !== theirs.parentId) {
        if (theirs.parentId === oldParentId) place = mine
        else if (mine.parentId === oldParentId) place = theirs
        else {
          conflicts.push({
            id: `${node.id}:location`,
            nodeId: node.id,
            kind: 'location',
            mine: { parentId: mine.parentId },
            theirs: { parentId: theirs.parentId, order: '' },
          })
        }
      } else if (moved(theirs)) place = theirs
    }
    drafts.set(node.id, { id: node.id, local: node, base: before, remote: other, place })
  }

  for (const other of remoteById.values()) {
    if (drafts.has(other.id)) continue
    const before = deletedBase.get(other.id) ?? null
    if (before) {
      conflicts.push({ id: `${other.id}:deleted`, nodeId: other.id, kind: 'deleted-here' })
    }
    drafts.set(other.id, {
      id: other.id,
      local: null,
      base: before,
      remote: other,
      place: remotePlace(other.folder),
    })
  }

  // A node that stays on GitHub below a folder deleted here brings that folder back.
  for (const draft of [...drafts.values()]) {
    const folder = draft.remote && parentFolder(draft.remote.folder.path)
    if (!folder || draft.place.parentId !== deletedKey(folder)) continue
    if (stillDeleted.has(folder) && !restoreDeleted(folder)) return giveUp()
    draft.place = { ...draft.place, parentId: remoteIdByPath.get(folder) ?? null }
  }

  // A node that stays needs its parents, also when GitHub deleted them.
  for (const draft of [...drafts.values()]) {
    let parentId = draft.place.parentId
    while (parentId !== null && !drafts.has(parentId)) {
      const parent = droppedLocal.get(parentId)
      if (!parent) {
        draft.place = { ...draft.place, parentId: null }
        break
      }
      droppedLocal.delete(parentId)
      keepLocal(parent)
      log.push({ code: 'kept-local-node', path: parent.path })
      parentId = parent.parentId
    }
  }

  // A moved under B here while B moved under A there: take GitHub's places, which have no cycle.
  for (const draft of drafts.values()) {
    const chain: Draft[] = []
    let current: Draft | undefined = draft
    while (current && !chain.includes(current)) {
      chain.push(current)
      current = current.place.parentId === null ? undefined : drafts.get(current.place.parentId)
    }
    if (!current) continue
    for (const member of chain.slice(chain.indexOf(current))) {
      if (member.remote) member.place = remotePlace(member.remote.folder)
      const stale = conflicts.findIndex((conflict) => conflict.id === `${member.id}:location`)
      if (stale !== -1) conflicts.splice(stale, 1)
      log.push({ code: 'broke-cycle', path: member.local?.path ?? member.remote!.folder.path })
    }
  }

  // --- 3. Paths: folders already on GitHub keep their name, others step aside -----------------

  const siblings = new Map<string | null, Draft[]>()
  for (const draft of drafts.values()) {
    const list = siblings.get(draft.place.parentId)
    if (list) list.push(draft)
    else siblings.set(draft.place.parentId, [draft])
  }
  const isRemotePlace = (draft: Draft) => {
    if (!draft.remote) return false
    const place = remotePlace(draft.remote.folder)
    return place.parentId === draft.place.parentId && place.slug === draft.place.slug
  }
  const pathOf = new Map<string, string>()
  const ordered: Draft[] = []
  const walk = (parentId: string | null, parentPath: string | null) => {
    const group = (siblings.get(parentId) ?? []).map((draft) => ({
      draft,
      rank: isRemotePlace(draft) ? 0 : 1,
    }))
    group.sort((a, b) => a.rank - b.rank || compareLexicographical(a.draft.id, b.draft.id))
    const taken = new Set<string>()
    for (const { draft } of group) {
      const slug = resolveUniqueSlug(draft.place.slug, taken)
      taken.add(slug)
      const path = deriveNodePath(parentPath, slug)
      if (slug !== draft.place.slug) log.push({ code: 'renamed-folder', path })
      pathOf.set(draft.id, path)
      ordered.push(draft)
      walk(draft.id, path)
    }
  }
  walk(null, null)

  // --- 4. Content -----------------------------------------------------------------------------

  const canvases: LocalCanvas[] = []
  const assets: LocalAsset[] = []

  /** Canvas and images of one node, or of the home page. */
  const mergePage = (
    nodeId: string,
    path: string,
    before: RepoFolder | null,
    after: RepoFolder | null,
  ): boolean => {
    const mine = canvasByNode.get(nodeId) ?? null
    const own = assetsByNode.get(nodeId) ?? []
    const prefix = path === '' ? '' : `${path}/`
    const canvas = mergeCanvasFile(nodeId, path, mine, before, after)
    if (canvas) canvases.push(reuse(mine, canvas))

    const used = referencedAssets(
      canvas?.loaded && !canvas.corrupt ? parseCanvas(canvas.raw) : null,
    )
    for (const asset of own) {
      const sha = after?.assets.get(asset.path)
      if (sha !== undefined) {
        const basePath = after!.path === '' ? asset.path : `${after!.path}/${asset.path}`
        const dirty = basePath !== prefix + asset.path
        assets.push(reuse(asset, { ...asset, sha, basePath, dirty }))
      } else if (after === null || asset.basePath === null || used.has(asset.path)) {
        // `sha` stays: Git still has the content even when no folder uses it any more.
        assets.push(reuse(asset, { ...asset, basePath: null, dirty: true }))
      }
    }
    for (const [relative, sha] of after?.assets ?? []) {
      if (own.some((asset) => asset.path === relative)) continue
      const basePath = after!.path === '' ? relative : `${after!.path}/${relative}`
      const dirty = basePath !== prefix + relative
      assets.push({ nodeId, path: relative, sha, basePath, dirty, hasBytes: false })
    }
    return canvas !== null
  }

  const mergeCanvasFile = (
    nodeId: string,
    path: string,
    mine: LocalCanvas | null,
    before: RepoFolder | null,
    after: RepoFolder | null,
  ): LocalCanvas | null => {
    const sha = after?.canvasSha ?? null
    if (after === null || sha === null) {
      if (!mine) return null
      const removedThere = after !== null && (before?.canvasSha ?? null) !== null
      if (removedThere && (!mine.dirty || !mine.loaded)) return null
      if (mine.loaded || mine.baseSha === null) {
        return { ...mine, path, basePath: null, baseSha: null, dirty: true }
      }
      const raw = read(mine.baseSha)
      if (raw === undefined) return mine
      const state = invalidState(parseCanvasJson(raw))
      return {
        ...mine,
        ...state,
        raw,
        path,
        basePath: null,
        baseSha: null,
        dirty: true,
        loaded: true,
      }
    }

    const moved = after.path !== path
    const synced = { nodeId, path, basePath: after.path, baseSha: sha }
    if (!mine?.loaded) return { ...synced, raw: '', corrupt: false, loaded: false, dirty: moved }
    if (sha === before?.canvasSha && mine.baseSha === sha) {
      return { ...mine, ...synced, dirty: mine.dirty || moved }
    }

    const theirsRaw = read(sha)
    const baseRaw = before?.canvasSha && mine.dirty ? read(before.canvasSha) : null
    if (theirsRaw === undefined || baseRaw === undefined) return mine
    const parsed = parseCanvasJson(theirsRaw)
    const takeTheirs = (): LocalCanvas => ({
      ...synced,
      ...invalidState(parsed),
      raw: theirsRaw,
      loaded: true,
      dirty: moved,
    })
    if (!mine.dirty || mine.raw === theirsRaw || mine.raw === baseRaw || mine.corrupt) {
      if (parsed.status !== 'ok')
        log.push({ code: 'invalid-remote-file', path: `${path}/canvas.json` })
      return takeTheirs()
    }
    if (parsed.status !== 'ok') {
      log.push({ code: 'invalid-remote-file', path: `${path}/canvas.json` })
      return { ...mine, ...synced, dirty: true, remoteInvalid: true }
    }
    const mineDoc = parseCanvas(mine.raw)
    if (!mineDoc) return takeTheirs()
    const merged = mergeCanvas(baseRaw === null ? null : parseCanvas(baseRaw), mineDoc, parsed.data)
    for (const { elementId, fields, mine: m, theirs: t } of merged.conflicts) {
      conflicts.push({
        id: `${nodeId}:element:${elementId}`,
        nodeId,
        kind: 'element',
        elementId,
        fields,
        mine: m,
        theirs: t,
      })
    }
    const raw = serializeCanvasJson(merged.doc)
    if (raw === serializeCanvasJson(parsed.data)) return takeTheirs()
    log.push({ code: 'merged', path: `${path === '' ? '' : `${path}/`}canvas.json` })
    return { ...synced, raw, corrupt: false, loaded: true, dirty: true }
  }

  const mergeNodeFile = (draft: Draft, path: string): LocalNode | null => {
    const { id, local: mine, remote: other } = draft
    const { parentId } = draft.place
    if (!other) {
      const node = mine!
      if (node.basePath === null) return { ...node, path, parentId }
      return { ...node, path, parentId, basePath: null, baseSha: null, dirty: true, extraFiles: [] }
    }

    const { folder } = other
    const sha = folder.nodeSha!
    const moved = folder.path !== path
    const synced = {
      id,
      path,
      parentId,
      basePath: folder.path,
      baseSha: sha,
      extraFiles: [...folder.extras.keys()].sort(compareLexicographical),
      hasCanvas: false,
    }
    if (mine && sha === draft.base?.nodeSha && mine.baseSha === sha) {
      return { ...mine, ...synced, dirty: mine.dirty || (moved && !mine.corrupt) }
    }

    const theirsRaw = read(sha)
    if (theirsRaw === undefined) return null
    const parsed = parseNodeJson(theirsRaw)
    if (parsed.status !== 'ok') {
      log.push({ code: 'invalid-remote-file', path: `${path}/node.json` })
      if (mine?.dirty && !mine.corrupt) {
        return { ...mine, ...synced, dirty: true, remoteInvalid: true }
      }
      const state = invalidState(parsed)
      return { ...synced, ...state, raw: theirsRaw, meta: placeholderMeta(id), dirty: false }
    }

    const theirs = other.repaired ? { ...parsed.data, id } : parsed.data
    const takeTheirs = (): LocalNode => ({
      ...synced,
      raw: other.repaired ? serializeNodeJson(theirs) : theirsRaw,
      meta: theirs,
      corrupt: false,
      dirty: moved || other.repaired,
    })
    if (!mine?.dirty || mine.corrupt || mine.raw === theirsRaw) return takeTheirs()

    const baseRaw = draft.base ? read(draft.base.nodeSha!) : null
    if (baseRaw === undefined) return null
    const baseParsed = baseRaw === null ? null : parseNodeJson(baseRaw)
    const merged = mergeNode(
      baseParsed?.status === 'ok' ? { ...baseParsed.data, id } : null,
      mine.meta,
      theirs,
    )
    const index = conflicts.findIndex((c) => c.id === `${id}:location`)
    const located = conflicts[index]
    if (located?.kind === 'location') {
      conflicts[index] = { ...located, theirs: { ...located.theirs, order: theirs.order } }
    }
    for (const conflict of merged.conflicts) {
      // The position among siblings is part of choosing the parent.
      if (conflict.field === 'order' && located) continue
      conflicts.push({
        id: `${id}:field:${conflict.field}`,
        nodeId: id,
        kind: 'field',
        ...conflict,
      })
    }
    const raw = serializeNodeJson(merged.node)
    if (raw === serializeNodeJson(theirs)) return takeTheirs()
    log.push({ code: 'merged', path: `${path}/node.json` })
    return { ...synced, raw, meta: merged.node, corrupt: false, dirty: true }
  }

  const nodes: LocalNode[] = []
  for (const draft of ordered) {
    const path = pathOf.get(draft.id)!
    const node = mergeNodeFile(draft, path)
    const hasCanvas = mergePage(draft.id, path, draft.base, draft.remote?.folder ?? null)
    if (node) nodes.push(reuse(draft.local, { ...node, hasCanvas }))
  }
  mergePage(VIRTUAL_ROOT_ID, '', base.root, remote.root)
  if (missing.size > 0) return giveUp()

  const pendingDeletes = [...stillDeleted.values()]
    .flatMap(folderFiles)
    .filter((file) => local.pendingDeletes.has(file))
  return {
    status: 'merged',
    workspace: {
      nodes,
      canvases,
      assets,
      pendingDeletes,
      rootExtraFiles: [...remote.root.extras.keys()].sort(compareLexicographical),
      conflicts,
      log,
    },
  }
}
