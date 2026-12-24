import type { TreeState } from '@/domain/tree'

type BranchHexes = readonly [string, string, string, string, string, string, string, string]

/** The branch hues, the same as `--branch-1..8` in `src/ui/tokens.css`. */
export const BRANCH_HEXES: Readonly<Record<'light' | 'dark', BranchHexes>> = {
  light: ['#2461b8', '#b23c27', '#785c00', '#6a45c2', '#0b7350', '#ad2a70', '#9c4f00', '#0a6c7c'],
  dark: ['#7db8ff', '#ff9a85', '#f5d565', '#c3a6ff', '#7fe3b8', '#ff9ecb', '#ffb26b', '#6fdde4'],
}

const BRANCH_COUNT = BRANCH_HEXES.dark.length

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

/** Which hue a stored color is, in either theme; `null` for a color from outside the palette. */
export function paletteIndexOf(hex: string): number | null {
  const wanted = hex.toLowerCase()
  const index = Math.max(BRANCH_HEXES.dark.indexOf(wanted), BRANCH_HEXES.light.indexOf(wanted))
  return index < 0 ? null : index
}

export function hashBranchIndex(id: string, paletteLength = BRANCH_COUNT): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  }
  return (h >>> 0) % paletteLength
}

/** Gives each top-level node a hue from its ID; neighbors never share one (`FR-MAP-09`). */
export function assignBranchIndexes(topLevelIds: readonly string[]): Map<string, number> {
  const indexes = new Map<string, number>()
  let previous = -1
  for (const id of topLevelIds) {
    let index = hashBranchIndex(id)
    if (index === previous) index = (index + 1) % BRANCH_COUNT
    indexes.set(id, index)
    previous = index
  }
  return indexes
}

/**
 * CSS color of the branch a node belongs to, the same one the map shows: its own color, else the
 * color of its top-level node, else the hue of that node. `null` for Home and unknown nodes.
 */
export function branchColorOf(tree: TreeState, nodeId: string): string | null {
  const node = tree.nodes[nodeId]
  if (!node) return null
  let top = node
  for (let hops = 0; top.parentId !== null && hops < 10_000; hops += 1) {
    const parent = tree.nodes[top.parentId]
    if (!parent) break
    top = parent
  }
  for (const color of [node.meta.color, top.meta.color]) {
    if (typeof color !== 'string' || !HEX_COLOR_RE.test(color)) continue
    const index = paletteIndexOf(color)
    return index === null ? color : `var(--branch-${index + 1})`
  }
  const index = assignBranchIndexes(tree.rootIds).get(top.id) ?? hashBranchIndex(top.id)
  return `var(--branch-${index + 1})`
}
