import { describe, expect, it } from 'vitest'
import type { CanvasJson, CanvasTextElement } from '@/domain/schema'
import { CONFLICT_COPY_ALT, applyConflictToCanvas } from '@/domain/merge/resolve'

const NOW = '2026-12-22T00:00:00Z'
const ID = 'e_aaaaaaaa'
const text = (patch: Partial<CanvasTextElement>): CanvasTextElement => ({
  type: 'text',
  x: 100,
  y: 50,
  w: 300,
  z: 'a0',
  style: { bg: 'accent', border: 'auto' },
  content: { type: 'doc', content: [] },
  updatedAt: '2026-12-01T00:00:00Z',
  ...patch,
})
const doc = (elements: CanvasJson['elements']): CanvasJson => ({ schema: 2, elements })

describe('applyConflictToCanvas [FR-CNF-02]', () => {
  const mine = text({ textScale: 1.5 })
  const theirs = text({ x: 900 })
  const conflict = { elementId: ID, mine, theirs } as unknown as Parameters<
    typeof applyConflictToCanvas
  >[1]

  it('puts the marked copy beside the scaled element, on an unused ID', () => {
    const ids = [ID, 'e_bbbbbbbb']
    const result = applyConflictToCanvas(doc({ [ID]: mine }), conflict, 'both', NOW, () =>
      ids.shift()!,
    )
    expect(result.elements).toEqual({
      [ID]: mine,
      e_bbbbbbbb: {
        ...theirs,
        x: 574,
        y: 50,
        updatedAt: NOW,
        style: { bg: 'accent', border: 'warning' },
      },
    })
  })

  it('marks a copied image through its alt text', () => {
    const image = { type: 'image', asset: 'assets/a.png', x: 0, y: 0, w: 80, h: 60, z: 'a0' }
    const both = { ...conflict, theirs: image } as unknown as typeof conflict
    const result = applyConflictToCanvas(doc({ [ID]: mine }), both, 'both', NOW, () => 'e_cccccccc')
    expect(result.elements.e_cccccccc).toMatchObject({ x: 574, alt: CONFLICT_COPY_ALT })
  })

  it('takes or removes the element as on GitHub, and never touches the input', () => {
    const before = doc({ [ID]: mine })
    const never = () => 'e_dddddddd'
    expect(applyConflictToCanvas(before, conflict, 'theirs', NOW, never).elements[ID]).toBe(theirs)
    const gone = { ...conflict, theirs: null }
    expect(applyConflictToCanvas(before, gone, 'theirs', NOW, never).elements).toEqual({})
    expect(applyConflictToCanvas(before, gone, 'mine', NOW, never)).toBe(before)
    expect(before).toEqual(doc({ [ID]: mine }))
  })
})
