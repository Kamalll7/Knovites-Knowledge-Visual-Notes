import type { CanvasElement, CanvasJson } from '@/domain/schema'
import type { ElementConflict } from '@/domain/merge/merge-canvas'

export type ConflictChoice = 'mine' | 'theirs' | 'both'

/** Offset of the second copy, so that both are visible. */
const COPY_OFFSET = 24
export const CONFLICT_COPY_ALT = 'Conflict copy'

/** The marker stays inside the file format: a border colour for text, the alt text for images. */
function asCopy(element: CanvasElement, now: string): CanvasElement {
  const place = { x: element.x + COPY_OFFSET, y: element.y + COPY_OFFSET, updatedAt: now }
  return element.type === 'text'
    ? { ...element, ...place, style: { ...element.style, border: 'warning' } }
    : { ...element, ...place, alt: CONFLICT_COPY_ALT }
}

/** Puts the other version of one element into the current canvas (`FR-CNF-02`). */
export function applyConflictToCanvas(
  doc: CanvasJson,
  conflict: ElementConflict,
  choice: ConflictChoice,
  now: string,
  newElementId: () => string,
): CanvasJson {
  if (choice === 'mine') return doc
  const { elementId, theirs } = conflict
  const elements = { ...doc.elements }
  if (!theirs) {
    if (choice === 'theirs') delete elements[elementId]
  } else if (choice === 'both' && elements[elementId]) {
    let id = newElementId()
    while (elements[id]) id = newElementId()
    elements[id] = asCopy(theirs, now)
  } else {
    elements[elementId] = theirs
  }
  return { ...doc, elements }
}
