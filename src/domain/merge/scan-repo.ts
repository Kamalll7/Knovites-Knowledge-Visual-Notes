import { ASSETS_DIR, CANVAS_FILE, KNOVITES_META_FILE, NODE_META_FILE } from '@/domain/schema'
import {
  FORBIDDEN_SLUGS,
  ROOT_RESERVED_NAMES,
  compareLexicographical,
  parseNodeFilePath,
} from '@/domain/tree'

/** File path to Git blob SHA. */
export type RepoFiles = ReadonlyMap<string, string>

/** One node folder, or the repository root (`path: ''`, `nodeSha: null`). */
export interface RepoFolder {
  readonly path: string
  readonly nodeSha: string | null
  readonly canvasSha: string | null
  /** `assets/<file>` to SHA. */
  readonly assets: ReadonlyMap<string, string>
  /** Files the app does not know, relative to the folder. Never changed on their own. */
  readonly extras: ReadonlyMap<string, string>
}

export interface RepoScan {
  /** Sorted by path, so a parent always comes before its children. */
  readonly nodes: ReadonlyMap<string, RepoFolder>
  readonly root: RepoFolder
  readonly metaSha: string | null
}

export function parentFolder(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

export function lastSegment(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** Finds the nodes in a list of repository files (`docs/data-format.md` §5.1). */
export function scanRepo(files: RepoFiles): RepoScan {
  type Draft = {
    path: string
    nodeSha: string | null
    canvasSha: string | null
    assets: Map<string, string>
    extras: Map<string, string>
  }
  const draft = (path: string, nodeSha: string | null): Draft => ({
    path,
    nodeSha,
    canvasSha: null,
    assets: new Map(),
    extras: new Map(),
  })

  const nodes = new Map<string, Draft>()
  const candidates = [...files.keys()]
    .flatMap((file) => parseNodeFilePath(file) ?? [])
    .sort(compareLexicographical)
  for (const path of candidates) {
    const parent = parentFolder(path)
    const slug = lastSegment(path)
    if (FORBIDDEN_SLUGS.has(slug) || (parent === '' && ROOT_RESERVED_NAMES.has(slug))) continue
    // A node inside a folder that is no node stays a plain file of whatever contains it.
    if (parent !== '' && !nodes.has(parent)) continue
    nodes.set(path, draft(path, files.get(`${path}/${NODE_META_FILE}`)!))
  }

  const root = draft('', null)
  for (const [file, sha] of files) {
    let owner = parentFolder(file)
    while (owner !== '' && !nodes.has(owner)) owner = parentFolder(owner)
    const folder = nodes.get(owner) ?? root
    const relative = folder.path === '' ? file : file.slice(folder.path.length + 1)
    if (folder !== root && relative === NODE_META_FILE) continue
    if (folder === root && relative === KNOVITES_META_FILE) continue
    if (relative === CANVAS_FILE) folder.canvasSha = sha
    else if (relative.startsWith(`${ASSETS_DIR}/`)) folder.assets.set(relative, sha)
    else folder.extras.set(relative, sha)
  }
  return { nodes, root, metaSha: files.get(KNOVITES_META_FILE) ?? null }
}

export function folderFiles(folder: RepoFolder): string[] {
  const prefix = folder.path === '' ? '' : `${folder.path}/`
  return [
    ...(folder.nodeSha !== null ? [NODE_META_FILE] : []),
    ...(folder.canvasSha !== null ? [CANVAS_FILE] : []),
    ...folder.assets.keys(),
    ...folder.extras.keys(),
  ].map((relative) => prefix + relative)
}
