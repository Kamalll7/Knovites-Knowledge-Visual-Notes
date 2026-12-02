import type { CanvasJson } from '@/domain/schema'

/** Maximum canvas undo steps kept in memory (`FR-CVS-06`). History is never persisted. */
export const CANVAS_HISTORY_LIMIT = 100

/**
 * Snapshot-based canvas history. Canvas documents are immutable (every edit returns a new
 * reference with structural sharing), so a step is simply the document as it was before the edit.
 */
export interface CanvasHistory {
  readonly past: readonly CanvasJson[]
  readonly future: readonly CanvasJson[]
}

export const EMPTY_CANVAS_HISTORY: CanvasHistory = Object.freeze({
  past: Object.freeze([]) as readonly CanvasJson[],
  future: Object.freeze([]) as readonly CanvasJson[],
})

export interface CanvasHistoryMove {
  readonly history: CanvasHistory
  readonly doc: CanvasJson
}

const capped = (list: readonly CanvasJson[]): readonly CanvasJson[] =>
  list.length > CANVAS_HISTORY_LIMIT ? list.slice(list.length - CANVAS_HISTORY_LIMIT) : list

/** Records `before` as a new undo step; a new step discards the redo branch. */
export function pushCanvasHistory(history: CanvasHistory, before: CanvasJson): CanvasHistory {
  return { past: capped([...history.past, before]), future: [] }
}

export const canUndo = (history: CanvasHistory): boolean => history.past.length > 0
export const canRedo = (history: CanvasHistory): boolean => history.future.length > 0

/** Steps back from `current`; `null` when there is nothing to undo. */
export function undoCanvasHistory(
  history: CanvasHistory,
  current: CanvasJson,
): CanvasHistoryMove | null {
  const doc = history.past.at(-1)
  if (doc === undefined) return null
  return {
    doc,
    history: { past: history.past.slice(0, -1), future: capped([...history.future, current]) },
  }
}

/** Steps forward from `current`; `null` when there is nothing to redo. */
export function redoCanvasHistory(
  history: CanvasHistory,
  current: CanvasJson,
): CanvasHistoryMove | null {
  const doc = history.future.at(-1)
  if (doc === undefined) return null
  return {
    doc,
    history: { past: capped([...history.past, current]), future: history.future.slice(0, -1) },
  }
}
