import { scanRepo } from '@/domain/merge'
import { KNOVITES_META_FILE } from '@/domain/schema'
import {
  VIRTUAL_ROOT_ID,
  compareLexicographical,
  resolveAssetFilePath,
  resolveCanvasFilePath,
  resolveExtraFilePath,
  resolveNodeFilePath,
} from '@/domain/tree'
import type { KnovitesDatabase } from '@/storage/db'
import { loadSyncBase } from '@/storage/sync-repository'

/** One file of an export: its text, an image of this device, or content only GitHub has. */
export type ExportFile = { readonly path: string } & (
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'asset'; readonly nodeId: string; readonly assetPath: string }
  | { readonly kind: 'remote'; readonly sha: string }
)

/**
 * All files of the knowledge base as they would be in the repository after a sync (`FR-EXP-01`):
 * local edits included, unknown files kept, notes in the Undo window left out. `knovites.json` is
 * missing from the list when no repository ever provided one.
 */
export async function listExportFiles(db: KnovitesDatabase): Promise<ExportFile[]> {
  const tables = [db.nodes, db.canvases, db.assets, db.settings, db.syncState]
  return db.transaction('r', tables, async () => {
    const base = scanRepo((await loadSyncBase(db)).files)
    const nodes = await db.nodes.where('deletedAt').equals(0).toArray()
    const folders = new Map<string, string>([[VIRTUAL_ROOT_ID, '']])
    const files: ExportFile[] = []

    for (const node of nodes) {
      folders.set(node.id, node.path)
      files.push({ path: resolveNodeFilePath(node.path), kind: 'text', text: node.rawNodeJson })
      const known = node.basePath === null ? undefined : base.nodes.get(node.basePath)
      for (const [name, sha] of known?.extras ?? []) {
        files.push({ path: resolveExtraFilePath(node.path, name), kind: 'remote', sha })
      }
    }
    for (const [path, sha] of base.root.extras) files.push({ path, kind: 'remote', sha })
    if (base.metaSha !== null) {
      files.push({ path: KNOVITES_META_FILE, kind: 'remote', sha: base.metaSha })
    }

    for (const canvas of await db.canvases.where('deletedAt').equals(0).toArray()) {
      const folder = folders.get(canvas.nodeId)
      if (folder === undefined) continue
      const path = resolveCanvasFilePath(folder)
      if (canvas.loaded) files.push({ path, kind: 'text', text: canvas.rawJson })
      else if (canvas.baseBlobSha) files.push({ path, kind: 'remote', sha: canvas.baseBlobSha })
    }
    // One by one, so that never all images are in memory at once.
    await db.assets
      .where('deletedAt')
      .equals(0)
      .each((asset) => {
        const folder = folders.get(asset.nodeId)
        if (folder === undefined) return
        const path = resolveAssetFilePath(folder, asset.path)
        if (asset.blob !== null) {
          files.push({ path, kind: 'asset', nodeId: asset.nodeId, assetPath: asset.path })
        } else if (asset.sha) files.push({ path, kind: 'remote', sha: asset.sha })
      })
    return files.sort((a, b) => compareLexicographical(a.path, b.path))
  })
}
