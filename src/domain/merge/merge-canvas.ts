import type { CanvasElement, CanvasJson } from '@/domain/schema'
import { deepEqual, latest, pickSide } from '@/domain/merge/three-way'

/**
 * Both sides changed the same thing. Until the user decides, the merged document holds `mine`.
 * `null` means that side deleted the element.
 */
export interface ElementConflict {
  readonly elementId: string
  readonly fields: readonly string[]
  readonly mine: CanvasElement | null
  /** The other version, with every change that did merge already applied. */
  readonly theirs: CanvasElement | null
}

export interface CanvasMergeResult {
  readonly doc: CanvasJson
  readonly conflicts: readonly ElementConflict[]
}

type Fields = Record<string, unknown>

/** Splits an element into the units that merge independently (`FR-CNF-01`, §6.12). */
function toFields(element: CanvasElement): Fields {
  const { x, y, w, z, rotation } = element
  if (element.type === 'text') {
    return {
      x,
      y,
      w,
      z,
      rotation,
      textScale: element.textScale,
      'style.bg': element.style.bg,
      'style.border': element.style.border,
      content: element.content,
    }
  }
  // An image file and its natural size only make sense together.
  const asset = { asset: element.asset, nw: element.nw, nh: element.nh }
  return { x, y, w, h: element.h, z, rotation, asset, alt: element.alt }
}

function fromFields(type: CanvasElement['type'], fields: Fields, updatedAt: string): CanvasElement {
  const {
    'style.bg': bg,
    'style.border': border,
    asset,
    ...rest
  } = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
  // The parts come from two valid elements of this type, so the result is one as well.
  return {
    type,
    ...rest,
    ...(type === 'text' ? { style: { bg, border } } : (asset as object)),
    updatedAt,
  } as unknown as CanvasElement
}

function withoutTimestamp(element: CanvasElement | null): unknown {
  return element && { ...element, updatedAt: undefined }
}

function mergeElement(
  id: string,
  base: CanvasElement | null,
  mine: CanvasElement | null,
  theirs: CanvasElement | null,
): { element: CanvasElement | null; conflict?: ElementConflict } {
  if (!mine && !theirs) return { element: null }
  if (deepEqual(mine, base)) return { element: theirs }
  if (deepEqual(theirs, base)) return { element: mine }

  const [b, m, t] = [base, mine, theirs].map(withoutTimestamp)
  if (mine && theirs && deepEqual(m, t)) {
    return { element: { ...mine, updatedAt: latest(mine.updatedAt, theirs.updatedAt) } }
  }
  // Only a timestamp differs from the base: that side did not change the element.
  if (deepEqual(m, b)) return { element: theirs }
  if (deepEqual(t, b)) return { element: mine }

  if (!mine || !theirs || mine.type !== theirs.type) {
    const fields = mine && theirs ? ['type'] : ['deleted']
    return { element: mine, conflict: { elementId: id, fields, mine, theirs } }
  }

  const mineFields = toFields(mine)
  const theirFields = toFields(theirs)
  const baseFields: Fields = base?.type === mine.type ? toFields(base) : {}
  const merged: Fields = {}
  const conflicting: string[] = []
  for (const key of Object.keys(mineFields)) {
    const side = pickSide(baseFields[key], mineFields[key], theirFields[key])
    if (side === null) conflicting.push(key)
    merged[key] = side === 'theirs' ? theirFields[key] : mineFields[key]
  }
  const updatedAt = latest(mine.updatedAt, theirs.updatedAt)
  const element = fromFields(mine.type, merged, updatedAt)
  if (conflicting.length === 0) return { element }

  for (const key of conflicting) merged[key] = theirFields[key]
  return {
    element,
    conflict: {
      elementId: id,
      fields: conflicting,
      mine: element,
      theirs: fromFields(mine.type, merged, updatedAt),
    },
  }
}

/** Three-way merge per element (`FR-CNF-01`). `base: null` means there is no common version. */
export function mergeCanvas(
  base: CanvasJson | null,
  mine: CanvasJson,
  theirs: CanvasJson,
): CanvasMergeResult {
  const elements: Record<string, CanvasElement> = {}
  const conflicts: ElementConflict[] = []
  const ids = new Set([
    ...Object.keys(mine.elements),
    ...Object.keys(theirs.elements),
    ...Object.keys(base?.elements ?? {}),
  ])
  for (const id of ids) {
    const { element, conflict } = mergeElement(
      id,
      base?.elements[id] ?? null,
      mine.elements[id] ?? null,
      theirs.elements[id] ?? null,
    )
    if (element) elements[id] = element
    if (conflict) conflicts.push(conflict)
  }
  return { doc: { schema: mine.schema, elements }, conflicts }
}
