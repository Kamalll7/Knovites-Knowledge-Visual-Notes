import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { DEMO_DATASET, MANDATORY_MAP_DATASETS } from '@/domain/datasets'
import {
  DEFAULT_COMPACT_LAYOUT_OPTIONS,
  DEFAULT_RADIAL_LAYOUT_CONFIG,
  MAP_ROOT_ID,
  compactRadialLayout,
  computeRadialLayout,
  computeVisible,
  type MapLayoutResult,
  type ZoomTier,
} from '@/domain/layout'
import { buildTree, type TreeBuildEntry, type TreeState } from '@/domain/tree'

const measureText = (text: string, font: string) =>
  text.length * Number.parseFloat(/([\d.]+)px/.exec(font)![1]!) * 0.52

function radial(tree: TreeState, focusId: string, tier: ZoomTier) {
  const visible = computeVisible({ tree, rootTitle: 'Home', focusId, zoomTier: tier })
  return computeRadialLayout({ visible, measureText, scale: 1, tier })
}

/** Box of a node with its outside label. */
function boxOf(layout: MapLayoutResult, id: string) {
  const { x, y, width, height, labelBox } = layout.nodes[id]!
  const box = {
    left: x - width / 2,
    right: x + width / 2,
    top: y - height / 2,
    bottom: y + height / 2,
  }
  if (!labelBox) return box
  return {
    left: Math.min(box.left, labelBox.x),
    right: Math.max(box.right, labelBox.x + labelBox.width),
    top: Math.min(box.top, labelBox.y),
    bottom: Math.max(box.bottom, labelBox.y + labelBox.height),
  }
}

function tooClose(layout: MapLayoutResult, gap: number): string[] {
  const boxes = layout.orderedIds.map((id) => ({ id, ...boxOf(layout, id) }))
  const pairs: string[] = []
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      const apart =
        a.right + gap <= b.left + 0.01 ||
        b.right + gap <= a.left + 0.01 ||
        a.bottom + gap <= b.top + 0.01 ||
        b.bottom + gap <= a.top + 0.01
      if (!apart) pairs.push(`${a.id} / ${b.id}`)
    }
  })
  return pairs
}

function size(layout: MapLayoutResult) {
  const boxes = layout.orderedIds.map((id) => boxOf(layout, id))
  return {
    width: Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left)),
    height: Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top)),
  }
}

/** Children of a node clockwise, starting with the first one in the list. */
function childOrder(layout: MapLayoutResult, parentId: string): string[] {
  const parent = layout.nodes[parentId]!
  const children = layout.orderedIds.filter((id) => layout.nodes[id]!.parentId === parentId)
  const angle = (id: string) =>
    Math.atan2(layout.nodes[id]!.y - parent.y, layout.nodes[id]!.x - parent.x)
  const sorted = [...children].sort((a, b) => angle(a) - angle(b))
  const start = sorted.indexOf(children[0]!)
  return [...sorted.slice(start), ...sorted.slice(0, start)]
}

/** Lines, by the node they lead to, that pass through a node they do not belong to. */
function linesBehindNodes(layout: MapLayoutResult): string[] {
  return layout.edges.flatMap((edge) => {
    const source = layout.nodes[edge.sourceId]!
    const target = layout.nodes[edge.targetId]!
    return layout.orderedIds
      .filter((id) => id !== source.id && id !== target.id)
      .filter((id) => {
        const box = boxOf(layout, id)
        return Array.from({ length: 101 }, (_, step) => step / 100).some((t) => {
          const x = source.x + (target.x - source.x) * t
          const y = source.y + (target.y - source.y) * t
          return x > box.left && x < box.right && y > box.top && y < box.bottom
        })
      })
      .map((id) => `${target.id} behind ${id}`)
  })
}

const datasets = Object.entries({ demo: DEMO_DATASET, ...MANDATORY_MAP_DATASETS }).map(
  ([name, dataset]) => ({ name, tree: buildTree([...dataset.entries]).state }),
)

describe('compactRadialLayout [FR-MAP-03]', () => {
  it.each(datasets)('keeps $name free of overlaps, in order, and smaller', ({ tree }) => {
    const focusIds = [MAP_ROOT_ID, tree.rootIds[0]!]
    for (const focusId of focusIds) {
      for (const tier of [2, 0] as const) {
        const before = radial(tree, focusId, tier)
        const after = compactRadialLayout(before)
        expect(after.orderedIds).toEqual(before.orderedIds)
        const gap =
          after === before
            ? DEFAULT_RADIAL_LAYOUT_CONFIG.minGapPx
            : DEFAULT_COMPACT_LAYOUT_OPTIONS.gapPx
        expect(tooClose(after, gap)).toEqual([])
        expect(size(after).width).toBeLessThanOrEqual(size(before).width + 0.01)
        expect(size(after).height).toBeLessThanOrEqual(size(before).height + 0.01)
        for (const id of after.orderedIds) {
          expect(childOrder(after, id)).toEqual(childOrder(before, id))
        }
      }
    }
  })

  it('makes wide maps small enough to be read on a laptop screen', () => {
    for (const { name, tree } of datasets) {
      const before = size(radial(tree, MAP_ROOT_ID, 2))
      const after = size(compactRadialLayout(radial(tree, MAP_ROOT_ID, 2)))
      expect(after.height / before.height, name).toBeLessThan(0.75)
    }
  })

  it('keeps lines from running behind other nodes on the demo map', () => {
    const { tree } = datasets[0]!
    for (const focusId of [MAP_ROOT_ID, ...tree.rootIds]) {
      const layout = compactRadialLayout(radial(tree, focusId, 2))
      expect(linesBehindNodes(layout), focusId).toEqual([])
    }
  })

  it('starts and ends every line on the edge of its nodes', () => {
    const layout = compactRadialLayout(radial(datasets[0]!.tree, MAP_ROOT_ID, 2))
    for (const edge of layout.edges) {
      const target = layout.nodes[edge.targetId]!
      const dx = Math.abs(edge.targetX - target.x) / (target.width / 2)
      const dy = Math.abs(edge.targetY - target.y) / (target.height / 2)
      expect(Math.max(dx, dy)).toBeCloseTo(1, 5)
    }
  })

  it('holds for any tree and gives the same answer twice', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(), fc.integer({ min: 2, max: 40 })), {
          minLength: 1,
          maxLength: 45,
        }),
        (shape) => {
          const paths: string[] = []
          const entries = shape.map(([parentSeed, titleLength], index): TreeBuildEntry => {
            const id = `n${index}`
            const parent = parentSeed % (index + 1)
            const path = parent === index ? id : `${paths[parent]}/${id}`
            paths.push(path)
            return {
              path,
              node: {
                schema: 1,
                id,
                title: 'x'.repeat(titleLength),
                type: 'concept',
                status: 'none',
                tags: [],
                order: `a${String(index).padStart(3, '0')}`,
                color: null,
                links: [],
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            }
          })
          const { state } = buildTree(entries)
          const before = radial(state, shape.length > 3 ? 'n1' : MAP_ROOT_ID, 2)
          const after = compactRadialLayout(before)
          expect(tooClose(after, after === before ? 0 : 14)).toEqual([])
          expect(compactRadialLayout(before)).toEqual(after)
        },
      ),
      { numRuns: 60 },
    )
  })
})
