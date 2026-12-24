import type { MapLayoutEdge, MapLayoutNode, MapLayoutResult } from './types'

export interface CompactLayoutOptions {
  /** Free space kept around every node (px). */
  readonly gapPx: number
  /** Visible length kept on the line between a node and its parent (px). */
  readonly linkPx: number
  /** Free space kept between a node and the lines of other nodes (px). */
  readonly lineGapPx: number
}

export const DEFAULT_COMPACT_LAYOUT_OPTIONS: CompactLayoutOptions = Object.freeze({
  gapPx: 14,
  linkPx: 44,
  lineGapPx: 6,
})

interface Rect {
  readonly x: number
  readonly y: number
  readonly halfW: number
  readonly halfH: number
}

type Interval = readonly [from: number, to: number]

const EPSILON = 1e-6

/** Directions tried for a node, as parts of the room it has; its own direction comes first. */
const TURN_SHARES = [0, -0.35, 0.35, -0.7, 0.7, -1, 1] as const
const MAX_TURN_RADIANS = (40 * Math.PI) / 180
/** A turn by one radian counts like this share of extra distance. */
const TURN_COST = 0.5
/** A line across a node or another line counts like this many gaps of extra distance. */
const CROSSING_COST = 6

/** In a larger fan some lines must pass behind nodes; other orders only make the map bigger. */
const MAX_REORDERED_SIBLINGS = 8

interface Line {
  readonly ax: number
  readonly ay: number
  readonly bx: number
  readonly by: number
}

/** True when the lines cross away from their ends, so lines of one parent do not count. */
function segmentsCross(ax: number, ay: number, bx: number, by: number, line: Line): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px)
  if (Math.hypot(ax - line.ax, ay - line.ay) < EPSILON) return false
  return (
    side(ax, ay, bx, by, line.ax, line.ay) * side(ax, ay, bx, by, line.bx, line.by) < -EPSILON &&
    side(line.ax, line.ay, line.bx, line.by, ax, ay) *
      side(line.ax, line.ay, line.bx, line.by, bx, by) <
      -EPSILON
  )
}

/**
 * How far each node may turn around its parent, to the left and to the right: less than half the
 * way to its neighbor, so siblings can never change places.
 */
function computeTurnRoom(layout: MapLayoutResult): Map<string, readonly [number, number]> {
  const around = new Map<string, Array<{ id: string | null; angle: number }>>()
  for (const id of layout.orderedIds) {
    const node = layout.nodes[id]!
    const parent = node.parentId ? layout.nodes[node.parentId] : undefined
    if (!parent) continue
    let list = around.get(parent.id)
    if (!list) {
      list = []
      around.set(parent.id, list)
      const above = parent.parentId ? layout.nodes[parent.parentId] : undefined
      if (above) list.push({ id: null, angle: Math.atan2(above.y - parent.y, above.x - parent.x) })
    }
    list.push({ id, angle: Math.atan2(node.y - parent.y, node.x - parent.x) })
  }
  const room = new Map<string, readonly [number, number]>()
  for (const list of around.values()) {
    list.sort((a, b) => a.angle - b.angle)
    list.forEach(({ id, angle }, index) => {
      if (id === null) return
      const gapTo = (other: number) => {
        const gap = Math.abs(other - angle) % (2 * Math.PI)
        return list.length === 1 ? 2 * Math.PI : gap
      }
      const before = list[(index - 1 + list.length) % list.length]!.angle
      const after = list[(index + 1) % list.length]!.angle
      const left = index === 0 ? 2 * Math.PI - gapTo(before) : gapTo(before)
      const right = index === list.length - 1 ? 2 * Math.PI - gapTo(after) : gapTo(after)
      const limit = (gap: number) => Math.min(MAX_TURN_RADIANS, Math.max(0, gap * 0.48))
      room.set(id, [limit(left), limit(right)])
    })
  }
  return room
}

/** Children of each parent, nearest first; parents always come before their children. */
function siblingGroups(layout: MapLayoutResult): MapLayoutNode[][] {
  const groups = new Map<string, MapLayoutNode[]>()
  const distance = (node: MapLayoutNode) => Math.hypot(node.x, node.y)
  const nodes = layout.orderedIds
    .map((id) => layout.nodes[id]!)
    .filter((node) => node.parentId !== null && layout.nodes[node.parentId] !== undefined)
    .sort((a, b) => a.depth - b.depth || distance(a) - distance(b))
  for (const node of nodes) {
    const group = groups.get(node.parentId!)
    if (group) group.push(node)
    else groups.set(node.parentId!, [node])
  }
  return [...groups.values()]
}

function byAngle(layout: MapLayoutResult, siblings: readonly MapLayoutNode[]): MapLayoutNode[] {
  const parent = layout.nodes[siblings[0]!.parentId!]!
  const angle = (node: MapLayoutNode) => Math.atan2(node.y - parent.y, node.x - parent.x)
  return [...siblings].sort((a, b) => angle(a) - angle(b))
}

/** Extent of a node with its outside label, relative to the node center. */
function footprint(node: MapLayoutNode): { dx: number; dy: number; halfW: number; halfH: number } {
  const label = node.labelBox
  const halfW = node.width / 2
  const halfH = node.height / 2
  if (!label) return { dx: 0, dy: 0, halfW, halfH }
  const minX = Math.min(-halfW, label.x - node.x)
  const maxX = Math.max(halfW, label.x + label.width - node.x)
  const minY = Math.min(-halfH, label.y - node.y)
  const maxY = Math.max(halfH, label.y + label.height - node.y)
  return {
    dx: (minX + maxX) / 2,
    dy: (minY + maxY) / 2,
    halfW: (maxX - minX) / 2,
    halfH: (maxY - minY) / 2,
  }
}

/** Range of `t >= 0` where `(ox, oy) + t * (ux, uy)` is inside a box, or `null`. */
function rayBoxInterval(
  ox: number,
  oy: number,
  ux: number,
  uy: number,
  box: Rect,
): Interval | null {
  let from = 0
  let to = Number.POSITIVE_INFINITY
  for (const [origin, direction, center, half] of [
    [ox, ux, box.x, box.halfW],
    [oy, uy, box.y, box.halfH],
  ] as const) {
    if (Math.abs(direction) < EPSILON) {
      if (Math.abs(origin - center) >= half) return null
      continue
    }
    const a = (center - half - origin) / direction
    const b = (center + half - origin) / direction
    from = Math.max(from, Math.min(a, b))
    to = Math.min(to, Math.max(a, b))
  }
  return to - from > EPSILON ? [from, to] : null
}

/** Smallest distance that is in none of the ranges, which are sorted by their start. */
function firstFree(blocked: readonly Interval[]): number {
  let t = 0
  for (const [start, end] of blocked) {
    if (start - EPSILON > t) break
    if (end > t) t = end + EPSILON
  }
  return t
}

/** Point where the line from a node's center toward `(tx, ty)` leaves the node. */
export function nodeBoundaryPoint(
  node: Pick<MapLayoutNode, 'shape' | 'radius' | 'width' | 'height'>,
  x: number,
  y: number,
  tx: number,
  ty: number,
): { readonly x: number; readonly y: number } {
  const dx = tx - x
  const dy = ty - y
  const length = Math.hypot(dx, dy)
  if (length < EPSILON) return { x, y }
  if (node.shape === 'circle') {
    const r = node.radius ?? node.width / 2
    return { x: x + (dx / length) * r, y: y + (dy / length) * r }
  }
  const t = Math.min(
    dx !== 0 ? node.width / 2 / Math.abs(dx) : Number.POSITIVE_INFINITY,
    dy !== 0 ? node.height / 2 / Math.abs(dy) : Number.POSITIVE_INFINITY,
  )
  return { x: x + dx * t, y: y + dy * t }
}

function boundsSize(boxes: Iterable<Rect>): { width: number; height: number } {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const box of boxes) {
    minX = Math.min(minX, box.x - box.halfW)
    maxX = Math.max(maxX, box.x + box.halfW)
    minY = Math.min(minY, box.y - box.halfH)
    maxY = Math.max(maxY, box.y + box.halfH)
  }
  return { width: maxX - minX, height: maxY - minY }
}

/**
 * Pulls every node of a finished radial layout toward its parent until something is in the way.
 *
 * Rings give each capsule room for its diagonal in every direction, but above and below the center
 * only its small height is needed. A node may turn a little to come closer or to keep its line clear
 * of others, but siblings keep their order around the parent. No two nodes come closer than `gapPx`.
 * When a map would not get smaller this way, the given layout is returned unchanged.
 */
export function compactRadialLayout<T extends MapLayoutNode>(
  layout: MapLayoutResult<T>,
  options: CompactLayoutOptions = DEFAULT_COMPACT_LAYOUT_OPTIONS,
): MapLayoutResult<T> {
  const root = layout.nodes[layout.rootId]
  if (!root || layout.orderedIds.length < 2) return layout
  const { gapPx, linkPx, lineGapPx } = options

  const groups = siblingGroups(layout)
  const centers = new Map([[root.id, { x: root.x, y: root.y }]])
  const boxes = new Map<string, Rect>()
  const lines: Line[] = []
  const rootPrint = footprint(root)
  boxes.set(root.id, {
    x: root.x + rootPrint.dx,
    y: root.y + rootPrint.dy,
    halfW: rootPrint.halfW,
    halfH: rootPrint.halfH,
  })

  const turnRoom = computeTurnRoom(layout)

  /** Puts one node as close to its parent as it gets; returns its cost and what its line crosses. */
  const place = (node: MapLayoutNode): { readonly cost: number; readonly crossings: number } => {
    const oldParent = layout.nodes[node.parentId!]!
    const parent = centers.get(node.parentId!)!
    const angle = Math.atan2(node.y - oldParent.y, node.x - oldParent.x)
    const print = footprint(node)
    const halfW = print.halfW + lineGapPx
    const halfH = print.halfH + lineGapPx

    let best: { x: number; y: number; cost: number; crossings: number } | null = null
    for (const share of TURN_SHARES) {
      const turn = share * (turnRoom.get(node.id)?.[share < 0 ? 0 : 1] ?? 0)
      if (share !== 0 && turn === 0) continue
      const ux = Math.cos(angle + turn)
      const uy = Math.sin(angle + turn)
      // The node's box moves along a ray; other boxes grow by its size, so only a point is tested.
      const ox = parent.x + print.dx
      const oy = parent.y + print.dy

      const blocked: Interval[] = []
      for (const [id, box] of boxes) {
        const gap = id === node.parentId ? linkPx : gapPx
        const hit = rayBoxInterval(ox, oy, ux, uy, {
          x: box.x,
          y: box.y,
          halfW: box.halfW + print.halfW + gap,
          halfH: box.halfH + print.halfH + gap,
        })
        if (hit) blocked.push(hit)
      }
      for (const line of lines) {
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(line.bx - line.ax, line.by - line.ay) / Math.min(halfW, halfH)),
        )
        for (let step = 0; step <= steps; step += 1) {
          const x = line.ax + ((line.bx - line.ax) * step) / steps
          const y = line.ay + ((line.by - line.ay) * step) / steps
          const hit = rayBoxInterval(ox, oy, ux, uy, { x, y, halfW, halfH })
          if (hit) blocked.push(hit)
        }
      }
      blocked.sort((a, b) => a[0] - b[0])
      const distance = firstFree(blocked)
      const x = parent.x + ux * distance
      const y = parent.y + uy * distance

      let crossings = 0
      for (const [id, box] of boxes) {
        if (id === node.parentId) continue
        const hit = rayBoxInterval(parent.x, parent.y, x - parent.x, y - parent.y, box)
        if (hit && hit[0] < 1) crossings += 1
      }
      for (const line of lines) {
        if (segmentsCross(parent.x, parent.y, x, y, line)) crossings += 1
      }
      const cost =
        distance * (1 + Math.abs(turn) * TURN_COST) + crossings * CROSSING_COST * (gapPx + linkPx)
      if (best === null || cost < best.cost - EPSILON) best = { x, y, cost, crossings }
    }

    const { x, y } = best!
    centers.set(node.id, { x, y })
    boxes.set(node.id, {
      x: x + print.dx,
      y: y + print.dy,
      halfW: print.halfW,
      halfH: print.halfH,
    })
    lines.push({ ax: parent.x, ay: parent.y, bx: x, by: y })
    return best!
  }

  /** Children of one parent are placed together, so a bad order can be taken back. */
  const placeGroup = (group: readonly MapLayoutNode[]) => {
    const linesBefore = lines.length
    const tryOrder = (nodes: readonly MapLayoutNode[]) => {
      for (const { id } of group) {
        centers.delete(id)
        boxes.delete(id)
      }
      lines.length = linesBefore
      const results = nodes.map((node) => ({ node, ...place(node) }))
      return {
        nodes,
        cost: results.reduce((sum, result) => sum + result.cost, 0),
        crossing: results.filter((result) => result.crossings > 0).map((result) => result.node),
      }
    }
    let best = tryOrder(group)
    if (best.crossing.length === 0 || group.length < 2 || group.length > MAX_REORDERED_SIBLINGS) {
      return
    }
    // Whoever is placed first gets the free way, so the crossing nodes go first, then other orders.
    const crossing = new Set(best.crossing)
    let last = best
    for (const nodes of [
      [...best.crossing, ...group.filter((node) => !crossing.has(node))],
      byAngle(layout, group),
      byAngle(layout, group).reverse(),
      [...group].reverse(),
    ]) {
      last = tryOrder(nodes)
      if (last.cost < best.cost - EPSILON) best = last
      if (best.crossing.length === 0) break
    }
    if (best !== last) tryOrder(best.nodes)
  }

  for (const group of groups) placeGroup(group)

  const before = boundsSize(
    layout.orderedIds.map((id) => {
      const node = layout.nodes[id]!
      const print = footprint(node)
      return { x: node.x + print.dx, y: node.y + print.dy, halfW: print.halfW, halfH: print.halfH }
    }),
  )
  const after = boundsSize(boxes.values())
  if (after.width > before.width + EPSILON || after.height > before.height + EPSILON) return layout

  const nodes: Record<string, T> = {}
  for (const id of layout.orderedIds) {
    const node = layout.nodes[id]!
    const { x, y } = centers.get(id)!
    nodes[id] = {
      ...node,
      x,
      y,
      labelBox: node.labelBox
        ? { ...node.labelBox, x: node.labelBox.x - node.x + x, y: node.labelBox.y - node.y + y }
        : null,
    }
  }
  const edges = layout.edges.map((edge): MapLayoutEdge => {
    const source = nodes[edge.sourceId]!
    const target = nodes[edge.targetId]!
    const from = nodeBoundaryPoint(source, source.x, source.y, target.x, target.y)
    const to = nodeBoundaryPoint(target, target.x, target.y, source.x, source.y)
    return { ...edge, sourceX: from.x, sourceY: from.y, targetX: to.x, targetY: to.y }
  })
  return { ...layout, nodes, edges }
}
