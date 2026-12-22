import type { TreeState } from '@/domain/tree/types'
import { VIRTUAL_ROOT_ID } from '@/domain/tree/types'
import { compareLexicographical } from '@/domain/tree/order'

export interface Backlink {
  readonly sourceId: string
  readonly label?: string
}

/**
 * Nodes that point to `nodeId` (`FR-LNK-02`): through `node.links` or a `knovites:` link in their
 * canvas text. One entry per source, sorted by title; Home comes first.
 */
export function computeBacklinks(
  tree: TreeState,
  canvasLinkTargetsByNode: Readonly<Record<string, readonly string[]>>,
  nodeId: string,
): Backlink[] {
  const bySource = new Map<string, Backlink>()
  for (const node of Object.values(tree.nodes)) {
    if (node.id === nodeId) continue
    const link = node.meta.links.find((l) => l.to === nodeId)
    if (link) {
      bySource.set(node.id, { sourceId: node.id, ...(link.label ? { label: link.label } : {}) })
    }
  }
  for (const [sourceId, targets] of Object.entries(canvasLinkTargetsByNode)) {
    if (sourceId === nodeId || bySource.has(sourceId) || !targets.includes(nodeId)) continue
    if (sourceId !== VIRTUAL_ROOT_ID && !tree.nodes[sourceId]) continue
    bySource.set(sourceId, { sourceId })
  }
  const title = (id: string) => tree.nodes[id]?.meta.title.toLowerCase() ?? ''
  return [...bySource.values()].sort(
    (a, b) =>
      compareLexicographical(title(a.sourceId), title(b.sourceId)) ||
      compareLexicographical(a.sourceId, b.sourceId),
  )
}

/** Titles from the top-level ancestor down to the parent of `nodeId`. */
export function ancestorTitles(tree: TreeState, nodeId: string): string[] {
  const titles: string[] = []
  const seen = new Set<string>([nodeId])
  let parentId = tree.nodes[nodeId]?.parentId ?? null
  while (parentId !== null && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = tree.nodes[parentId]
    if (!parent) break
    titles.unshift(parent.meta.title || parent.slug)
    parentId = parent.parentId
  }
  return titles
}
