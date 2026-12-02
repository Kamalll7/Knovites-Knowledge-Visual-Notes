import { describe, expect, it } from 'vitest'
import {
  CANVAS_HISTORY_LIMIT,
  EMPTY_CANVAS_HISTORY,
  canRedo,
  canUndo,
  pushCanvasHistory,
  redoCanvasHistory,
  undoCanvasHistory,
} from '@/features/canvas/canvas-history'
import type { CanvasJson } from '@/domain/schema'

const doc = (n: number): CanvasJson => ({ schema: 2, elements: {}, _n: n }) as unknown as CanvasJson

describe('canvas undo/redo history [T4.7, FR-CVS-06]', () => {
  it('undoes and redoes snapshots in order', () => {
    const d0 = doc(0)
    const d1 = doc(1)
    const d2 = doc(2)
    let h = pushCanvasHistory(EMPTY_CANVAS_HISTORY, d0)
    h = pushCanvasHistory(h, d1)
    expect(canUndo(h)).toBe(true)
    expect(canRedo(h)).toBe(false)

    const u1 = undoCanvasHistory(h, d2)!
    expect(u1.doc).toBe(d1)
    const u2 = undoCanvasHistory(u1.history, u1.doc)!
    expect(u2.doc).toBe(d0)
    expect(undoCanvasHistory(u2.history, u2.doc)).toBeNull()
    expect(canRedo(u2.history)).toBe(true)

    const r1 = redoCanvasHistory(u2.history, u2.doc)!
    expect(r1.doc).toBe(d1)
    const r2 = redoCanvasHistory(r1.history, r1.doc)!
    expect(r2.doc).toBe(d2)
    expect(redoCanvasHistory(r2.history, r2.doc)).toBeNull()
  })

  it('clears the redo branch when a new step is recorded', () => {
    const h = pushCanvasHistory(pushCanvasHistory(EMPTY_CANVAS_HISTORY, doc(0)), doc(1))
    const undone = undoCanvasHistory(h, doc(2))!
    expect(canRedo(undone.history)).toBe(true)
    const branched = pushCanvasHistory(undone.history, undone.doc)
    expect(canRedo(branched)).toBe(false)
    expect(branched.past).toHaveLength(2)
  })

  it('keeps at most 100 steps, dropping the oldest', () => {
    expect(CANVAS_HISTORY_LIMIT).toBe(100)
    let h = EMPTY_CANVAS_HISTORY
    const docs = Array.from({ length: 105 }, (_, i) => doc(i))
    for (const d of docs) h = pushCanvasHistory(h, d)
    expect(h.past).toHaveLength(100)
    expect(h.past[0]).toBe(docs[5])
    expect(h.past.at(-1)).toBe(docs[104])

    let current = doc(999)
    let steps = 0
    for (;;) {
      const r = undoCanvasHistory(h, current)
      if (!r) break
      h = r.history
      current = r.doc
      steps++
    }
    expect(steps).toBe(100)
    expect(current).toBe(docs[5])
  })

  it('caps the redo stack too and never mutates its input', () => {
    const h0 = pushCanvasHistory(EMPTY_CANVAS_HISTORY, doc(0))
    const frozenPast = h0.past
    const u = undoCanvasHistory(h0, doc(1))!
    expect(h0.past).toBe(frozenPast)
    expect(h0.past).toHaveLength(1)
    expect(u.history.future).toHaveLength(1)
    expect(EMPTY_CANVAS_HISTORY.past).toHaveLength(0)
    expect(EMPTY_CANVAS_HISTORY.future).toHaveLength(0)
  })
})
