import type { CanvasElement, CanvasJson } from '@/domain/schema'
import type { ElementConflict } from '@/domain/merge/merge-canvas'

export type ConflictChoice = 'mine' | 'theirs' | 'both'

const COPY_GAP = 24
export const CONFLICT_COPY_ALT = 'Conflict copy'

/**
 * Both versions can be read at once: the copy goes to the right of the user's element. The marker
 * stays inside the file format: a border colour for text, the alt text for images.
 */
function asCopy(element: CanvasElement, mine: CanvasElement, now: string): CanvasElement {
  const width = mine.w * (mine.type === 'text' ? (mine.textScale ?? 1) : 1)
  const place = { x: Math.round(mine.x + width) + COPY_GAP, y: mine.y, updatedAt: now }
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
    const mine = elements[elementId]
    let id = newElementId()
    while (elements[id]) id = newElementId()
    elements[id] = asCopy(theirs, mine, now)
  } else {
    elements[elementId] = theirs
  }
  return { ...doc, elements }
}
