import { describe, expect, it } from 'vitest'
import {
  CANVAS_SCHEMA_VERSION,
  ELEMENT_ID_REGEX,
  createEmptyCanvas,
  type CanvasJson,
} from '@/domain/schema'
import {
  addTextElementToCanvas,
  canvasDocToFlowNodes,
  createPlainTextDoc,
  decorateFlowNodes,
  updateTextElementContent,
} from '@/features/canvas/canvas-model'

const NOW = '2026-11-27T11:00:00Z'

describe('canvas-model pure mapping & immutable updates [T4.2, FR-CVS-01, FR-TXT-08]', () => {
  it('maps CanvasJson elements to React Flow nodes ordered by fractional z-index', () => {
    const doc: CanvasJson = {
      schema: CANVAS_SCHEMA_VERSION,
      elements: {
        e_top00002: {
          type: 'text',
          x: 420,
          y: 120,
          w: 300,
          z: 'a2',
          textScale: 1.5,
          style: { bg: 'none', border: 'none' },
          content: createPlainTextDoc('Top note'),
          updatedAt: NOW,
        },
        e_img00001: {
          type: 'image',
          x: 80,
          y: 260,
          w: 400,
          h: 240,
          z: 'a1',
          asset: 'assets/3fa9c1d2e4b5a671.webp',
          nw: 1600,
          nh: 960,
          alt: 'Stack diagram',
          updatedAt: NOW,
        },
        e_base0000: {
          type: 'text',
          x: 40,
          y: 40,
          w: 320,
          z: 'a0',
          style: { bg: 'auto', border: 'auto' },
          content: createPlainTextDoc('Base note'),
          updatedAt: NOW,
        },
      },
    }

    const nodes = canvasDocToFlowNodes(doc)
    expect(nodes.map((n) => n.id)).toEqual(['e_base0000', 'e_img00001', 'e_top00002'])
    expect(nodes.map((n) => n.type)).toEqual(['canvasText', 'canvasImage', 'canvasText'])
    expect(nodes[0]?.position).toEqual({ x: 40, y: 40 })
    expect(nodes[0]?.zIndex).toBe(1)
    expect(nodes[1]?.zIndex).toBe(2)
    expect(nodes[2]?.zIndex).toBe(3)
    expect(nodes[2]?.style).toEqual({ width: 450 })
  })

  it('produces brand new CanvasJson and TipTapDoc references without mutating previous state', () => {
    const empty = createEmptyCanvas()
    const { doc: doc1, elementId } = addTextElementToCanvas(empty, {
      x: 100,
      y: 80,
      text: 'First box',
      now: NOW,
    })

    expect(ELEMENT_ID_REGEX.test(elementId)).toBe(true)
    expect(doc1).not.toBe(empty)
    expect(doc1.elements).not.toBe(empty.elements)
    expect(Object.keys(empty.elements)).toEqual([])
    expect(Object.keys(doc1.elements)).toEqual([elementId])

    const elBefore = doc1.elements[elementId]!
    expect(elBefore.type).toBe('text')
    const contentBefore = elBefore.type === 'text' ? elBefore.content : null

    const doc2 = updateTextElementContent(
      doc1,
      elementId,
      createPlainTextDoc('Updated box'),
      '2026-11-27T11:05:00Z',
    )
    expect(doc2).not.toBe(doc1)
    expect(doc2.elements).not.toBe(doc1.elements)
    expect(doc2.elements[elementId]).not.toBe(elBefore)
    const elAfter = doc2.elements[elementId]!
    expect(elAfter.type).toBe('text')
    if (elAfter.type === 'text') {
      expect(elAfter.content).not.toBe(contentBefore)
      expect(elAfter.content.content?.[0]?.content?.[0]?.text).toBe('Updated box')
    }
    // Original doc1 remained completely immutable
    if (elBefore.type === 'text') {
      expect(elBefore.content.content?.[0]?.content?.[0]?.text).toBe('First box')
    }
  })
})

describe('canvas-model node reference stability [T4.4, FR-CVS-04, FR-CVS-08]', () => {
  function twoBoxes(): { doc: CanvasJson; a: string; b: string } {
    const first = addTextElementToCanvas(createEmptyCanvas(), { x: 0, y: 0, text: 'A', now: NOW })
    const second = addTextElementToCanvas(first.doc, { x: 400, y: 0, text: 'B', now: NOW })
    return { doc: second.doc, a: first.elementId, b: second.elementId }
  }

  const NO_DECOR = {
    selected: new Set<string>(),
    positions: new Map(),
    sizes: new Map(),
    measured: new Map(),
    editingId: null,
  }

  it('reuses node objects for elements whose reference and z order did not change', () => {
    const { doc, a, b } = twoBoxes()
    const before = canvasDocToFlowNodes(doc)
    const edited = updateTextElementContent(doc, a, createPlainTextDoc('A2'), NOW)
    const after = canvasDocToFlowNodes(edited)
    expect(after.find((n) => n.id === b)).toBe(before.find((n) => n.id === b))
    expect(after.find((n) => n.id === a)).not.toBe(before.find((n) => n.id === a))
  })

  it('updateTextElementContent is a no-op for structurally equal content', () => {
    const { doc, a } = twoBoxes()
    const el = doc.elements[a]!
    const same = el.type === 'text' ? JSON.parse(JSON.stringify(el.content)) : null
    expect(updateTextElementContent(doc, a, same, '2026-12-02T00:00:00Z')).toBe(doc)
  })

  it('decorates with measured size, selection, and edit flags while keeping stable references', () => {
    const { doc, a, b } = twoBoxes()
    const base = canvasDocToFlowNodes(doc)
    const measuredA = { width: 320, height: 90 }
    const decor = {
      ...NO_DECOR,
      selected: new Set([a]),
      measured: new Map([[a, measuredA]]),
      editingId: a,
    }
    const first = decorateFlowNodes(base, decor)
    const nodeA = first.find((n) => n.id === a)!
    expect(nodeA.measured).toBe(measuredA)
    expect(nodeA.selected).toBe(true)
    expect(nodeA.dragHandle).toBe('.knovites-drag-handle')
    expect(nodeA.type === 'canvasText' && nodeA.data.isEditing).toBe(true)
    // Undecorated nodes pass through unchanged.
    expect(first.find((n) => n.id === b)).toBe(base.find((n) => n.id === b))

    // Same inputs (new Set/Map instances, same entries) → same node objects (no React Flow remeasure).
    const second = decorateFlowNodes(base, {
      ...decor,
      selected: new Set([a]),
      measured: new Map([[a, measuredA]]),
    })
    expect(second.find((n) => n.id === a)).toBe(nodeA)

    // A changed input produces a new object.
    const third = decorateFlowNodes(base, { ...decor, editingId: null })
    expect(third.find((n) => n.id === a)).not.toBe(nodeA)
    expect(third.find((n) => n.id === a)!.dragHandle).toBeUndefined()
  })
})
