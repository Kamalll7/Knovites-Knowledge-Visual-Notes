import { describe, expect, it } from 'vitest'
import {
  CANVAS_SCHEMA_VERSION,
  ELEMENT_ID_REGEX,
  type CanvasImageElement,
  type CanvasJson,
  type CanvasTextElement,
  type TipTapDoc,
} from '@/domain/schema'
import { createPlainTextDoc } from '@/features/canvas/canvas-model'
import {
  CANVAS_PASTE_OFFSET,
  addImageElements,
  IMAGE_RESIZE_POLICY,
  TEXT_RESIZE_POLICY,
  bringElementsForward,
  bringElementsToFront,
  deleteCanvasElements,
  duplicateCanvasElements,
  moveCanvasElements,
  nudgeCanvasElements,
  parseCanvasClipboard,
  pasteCanvasElements,
  resizeImageElement,
  resizeTextElement,
  sendElementsBackward,
  sendElementsToBack,
  serializeCanvasClipboard,
  setTextElementScale,
  sortedElementIdsByZ,
  toggleTextElementsMark,
  updateTextElementStyle,
} from '@/features/canvas/canvas-operations'

const NOW = '2026-12-02T10:00:00Z'
const LATER = '2026-12-02T11:00:00Z'

function text(z: string, extra: Partial<CanvasTextElement> = {}): CanvasTextElement {
  return {
    type: 'text',
    x: 100,
    y: 100,
    w: 320,
    z,
    style: { bg: 'auto', border: 'auto' },
    content: createPlainTextDoc(`note ${z}`),
    updatedAt: NOW,
    ...extra,
  }
}

function image(z: string, extra: Partial<CanvasImageElement> = {}): CanvasImageElement {
  return {
    type: 'image',
    x: 500,
    y: 80,
    w: 400,
    h: 200,
    z,
    asset: 'assets/3fa9c1d2e4b5a671.webp',
    nw: 1600,
    nh: 800,
    updatedAt: NOW,
    ...extra,
  }
}

function makeDoc(): CanvasJson {
  return {
    schema: CANVAS_SCHEMA_VERSION,
    elements: {
      e_aaaaaaa1: text('a0'),
      e_aaaaaaa2: text('a1', { x: 200, y: 300 }),
      e_aaaaaaa3: image('a2'),
      e_aaaaaaa4: text('a3', { textScale: 1.5 }),
    },
  }
}

function frozen<T>(value: T): T {
  const deepFreeze = (obj: unknown) => {
    if (obj && typeof obj === 'object') {
      Object.freeze(obj)
      for (const v of Object.values(obj)) deepFreeze(v)
    }
  }
  deepFreeze(value)
  return value
}

let idCounter = 0
const idFactory = (existing: ReadonlySet<string>) => {
  for (;;) {
    idCounter += 1
    const id = `e_new${idCounter.toString().padStart(5, '0')}`
    if (!existing.has(id)) return id
  }
}

describe('canvas-operations: move & nudge [T4.3, FR-CVS-03]', () => {
  it('moves elements immutably with rounded finite coordinates and fresh updatedAt', () => {
    const doc = frozen(makeDoc())
    const next = moveCanvasElements(doc, [{ id: 'e_aaaaaaa1', x: 10.6, y: -4.4 }], LATER)
    expect(next).not.toBe(doc)
    expect(next.elements.e_aaaaaaa1).toMatchObject({ x: 11, y: -4, updatedAt: LATER })
    expect(next.elements.e_aaaaaaa2).toBe(doc.elements.e_aaaaaaa2)
  })

  it('ignores non-finite or unknown updates and returns the same reference when nothing changes', () => {
    const doc = frozen(makeDoc())
    expect(moveCanvasElements(doc, [{ id: 'e_missing0', x: 1, y: 1 }], LATER)).toBe(doc)
    expect(moveCanvasElements(doc, [{ id: 'e_aaaaaaa1', x: Number.NaN, y: 2 }], LATER)).toBe(doc)
    expect(moveCanvasElements(doc, [{ id: 'e_aaaaaaa1', x: 100, y: 100 }], LATER)).toBe(doc)
  })

  it('nudges selected elements by a delta', () => {
    const doc = frozen(makeDoc())
    const next = nudgeCanvasElements(doc, ['e_aaaaaaa1', 'e_aaaaaaa3'], 10, -1, LATER)
    expect(next.elements.e_aaaaaaa1).toMatchObject({ x: 110, y: 99 })
    expect(next.elements.e_aaaaaaa3).toMatchObject({ x: 510, y: 79 })
  })
})

describe('canvas-operations: text resize (owner decision 2026-11-27) [T4.3, FR-CVS-03]', () => {
  it('side handle (reflow) changes w only and keeps textScale untouched', () => {
    const doc = frozen(makeDoc())
    const next = resizeTextElement(
      doc,
      'e_aaaaaaa4',
      { mode: 'reflow', x: 80, y: 100, width: 600 },
      LATER,
    )
    const el = next.elements.e_aaaaaaa4 as CanvasTextElement
    // Visual width 600 at scale 1.5 → logical w = 400
    expect(el.w).toBe(400)
    expect(el.textScale).toBe(1.5)
    expect(el.x).toBe(80)
    expect(el.updatedAt).toBe(LATER)
  })

  it('side handle clamps logical width to [160, 1200]', () => {
    const doc = frozen(makeDoc())
    const narrow = resizeTextElement(doc, 'e_aaaaaaa1', {
      mode: 'reflow',
      x: 100,
      y: 100,
      width: 20,
    })
    expect((narrow.elements.e_aaaaaaa1 as CanvasTextElement).w).toBe(TEXT_RESIZE_POLICY.minW)
    const wide = resizeTextElement(doc, 'e_aaaaaaa1', {
      mode: 'reflow',
      x: 100,
      y: 100,
      width: 9999,
    })
    expect((wide.elements.e_aaaaaaa1 as CanvasTextElement).w).toBe(TEXT_RESIZE_POLICY.maxW)
    expect((wide.elements.e_aaaaaaa1 as CanvasTextElement).textScale).toBeUndefined()
  })

  it('corner handle (scale) updates textScale proportionally and keeps logical w', () => {
    const doc = frozen(makeDoc())
    const next = resizeTextElement(doc, 'e_aaaaaaa1', { mode: 'scale', x: 90, y: 90, width: 640 })
    const el = next.elements.e_aaaaaaa1 as CanvasTextElement
    expect(el.textScale).toBe(2)
    expect(el.w).toBe(320)
    expect(el.x).toBe(90)
  })

  it('corner handle clamps textScale to [0.5, 3.0] and normalizes 1 away', () => {
    const doc = frozen(makeDoc())
    const big = resizeTextElement(doc, 'e_aaaaaaa1', { mode: 'scale', x: 100, y: 100, width: 5000 })
    expect((big.elements.e_aaaaaaa1 as CanvasTextElement).textScale).toBe(3)
    const small = resizeTextElement(doc, 'e_aaaaaaa1', { mode: 'scale', x: 100, y: 100, width: 10 })
    expect((small.elements.e_aaaaaaa1 as CanvasTextElement).textScale).toBe(0.5)
    const back = resizeTextElement(doc, 'e_aaaaaaa4', { mode: 'scale', x: 100, y: 100, width: 320 })
    expect('textScale' in back.elements.e_aaaaaaa4!).toBe(false)
  })

  it('setTextElementScale resets scale to 1 by removing the property', () => {
    const doc = frozen(makeDoc())
    const next = setTextElementScale(doc, ['e_aaaaaaa4', 'e_aaaaaaa3'], 1, LATER)
    expect('textScale' in next.elements.e_aaaaaaa4!).toBe(false)
    expect(next.elements.e_aaaaaaa3).toBe(doc.elements.e_aaaaaaa3)
  })
})

describe('canvas-operations: image resize (lock by default, Shift frees) [T4.3, FR-CVS-03]', () => {
  it('locks aspect ratio by default using the element ratio', () => {
    const doc = frozen(makeDoc())
    const next = resizeImageElement(
      doc,
      'e_aaaaaaa3',
      { x: 500, y: 80, width: 600, height: 500 },
      { lockAspectRatio: true },
    )
    const el = next.elements.e_aaaaaaa3 as CanvasImageElement
    expect(el.w).toBe(600)
    expect(el.h).toBe(300)
  })

  it('frees aspect ratio when Shift is held', () => {
    const doc = frozen(makeDoc())
    const next = resizeImageElement(
      doc,
      'e_aaaaaaa3',
      { x: 500, y: 80, width: 600, height: 500 },
      { lockAspectRatio: false },
    )
    const el = next.elements.e_aaaaaaa3 as CanvasImageElement
    expect(el.w).toBe(600)
    expect(el.h).toBe(500)
  })

  it('clamps image size within policy bounds while preserving ratio when locked', () => {
    const doc = frozen(makeDoc())
    const tiny = resizeImageElement(
      doc,
      'e_aaaaaaa3',
      { x: 0, y: 0, width: 10, height: 5 },
      { lockAspectRatio: true },
    )
    const el = tiny.elements.e_aaaaaaa3 as CanvasImageElement
    expect(el.h).toBeGreaterThanOrEqual(IMAGE_RESIZE_POLICY.minH)
    expect(el.w / el.h).toBeCloseTo(2, 1)
    const free = resizeImageElement(
      doc,
      'e_aaaaaaa3',
      { x: 0, y: 0, width: 5000, height: 2 },
      { lockAspectRatio: false },
    )
    const fe = free.elements.e_aaaaaaa3 as CanvasImageElement
    expect(fe.w).toBe(IMAGE_RESIZE_POLICY.maxW)
    expect(fe.h).toBe(IMAGE_RESIZE_POLICY.minH)
  })
})

describe('canvas-operations: delete, duplicate, clipboard [T4.3, FR-CVS-03]', () => {
  it('deletes one or many elements immutably', () => {
    const doc = frozen(makeDoc())
    const next = deleteCanvasElements(doc, ['e_aaaaaaa1', 'e_aaaaaaa3', 'e_missing0'])
    expect(Object.keys(next.elements).sort()).toEqual(['e_aaaaaaa2', 'e_aaaaaaa4'])
    expect(deleteCanvasElements(doc, ['e_missing0'])).toBe(doc)
  })

  it('duplicates with new ids, 20px offset, and z above the current max preserving relative order', () => {
    const doc = frozen(makeDoc())
    const { doc: next, newIds } = duplicateCanvasElements(doc, ['e_aaaaaaa2', 'e_aaaaaaa1'], {
      now: LATER,
      idFactory,
    })
    expect(newIds).toHaveLength(2)
    for (const id of newIds) expect(id).not.toMatch(/^e_aaaaaaa/)
    const [first, second] = newIds.map((id) => next.elements[id]!)
    // Order follows original z: e_aaaaaaa1 (a0) then e_aaaaaaa2 (a1)
    expect(first).toMatchObject({ x: 100 + CANVAS_PASTE_OFFSET, y: 100 + CANVAS_PASTE_OFFSET })
    expect(second).toMatchObject({ x: 200 + CANVAS_PASTE_OFFSET, y: 300 + CANVAS_PASTE_OFFSET })
    expect(first!.z > 'a3').toBe(true)
    expect(second!.z > first!.z).toBe(true)
    expect(first!.updatedAt).toBe(LATER)
    expect((first as CanvasTextElement).content).toEqual(
      (doc.elements.e_aaaaaaa1 as CanvasTextElement).content,
    )
    expect((first as CanvasTextElement).content).not.toBe(
      (doc.elements.e_aaaaaaa1 as CanvasTextElement).content,
    )
  })

  it('generates schema-valid element ids by default', () => {
    const doc = frozen(makeDoc())
    const { newIds } = duplicateCanvasElements(doc, ['e_aaaaaaa1'], { now: LATER })
    expect(newIds[0]).toMatch(ELEMENT_ID_REGEX)
  })

  it('round-trips the clipboard payload and pastes with new ids and offset', () => {
    const doc = frozen(makeDoc())
    const raw = serializeCanvasClipboard('01JC8ZR1B2C3D4E5F6G7H8J9KM', doc, [
      'e_aaaaaaa3',
      'e_aaaaaaa4',
    ])
    const payload = parseCanvasClipboard(raw)
    expect(payload).not.toBeNull()
    expect(Object.keys(payload!.elements)).toHaveLength(2)
    const {
      doc: next,
      newIds,
      assets,
    } = pasteCanvasElements(doc, payload!, {
      now: LATER,
      offsetStep: 1,
      idFactory,
    })
    expect(newIds).toHaveLength(2)
    expect(Object.keys(next.elements)).toHaveLength(6)
    const pastedImage = newIds.map((id) => next.elements[id]!).find((e) => e.type === 'image')!
    expect(pastedImage).toMatchObject({ x: 520, y: 100 })
    expect(assets).toEqual([
      { sourceNodeId: '01JC8ZR1B2C3D4E5F6G7H8J9KM', path: 'assets/3fa9c1d2e4b5a671.webp' },
    ])
  })

  it('rejects foreign or malicious clipboard payloads', () => {
    expect(parseCanvasClipboard('hello world')).toBeNull()
    expect(parseCanvasClipboard('{"knovites":"other"}')).toBeNull()
    const bad = JSON.stringify({
      knovites: 'canvas-clipboard',
      version: 1,
      sourceNodeId: 'x',
      elements: { e_aaaaaaa1: { type: 'script', x: 0 } },
    })
    expect(parseCanvasClipboard(bad)).toBeNull()
  })

  it('sanitizes javascript: links in pasted text content', () => {
    const payload = JSON.stringify({
      knovites: 'canvas-clipboard',
      version: 1,
      sourceNodeId: '__root__',
      elements: {
        e_aaaaaaa1: {
          ...text('a0'),
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'x',
                    marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                  },
                ],
              },
            ],
          },
        },
      },
    })
    const parsed = parseCanvasClipboard(payload)
    expect(JSON.stringify(parsed)).not.toContain('javascript:')
  })
})

describe('canvas-operations: z-order (fractional index) [T4.3, FR-CVS-03]', () => {
  it('brings selected elements to front preserving their relative order', () => {
    const doc = frozen(makeDoc())
    const next = bringElementsToFront(doc, ['e_aaaaaaa2', 'e_aaaaaaa1'], LATER)
    expect(sortedElementIdsByZ(next)).toEqual([
      'e_aaaaaaa3',
      'e_aaaaaaa4',
      'e_aaaaaaa1',
      'e_aaaaaaa2',
    ])
    expect(next.elements.e_aaaaaaa3).toBe(doc.elements.e_aaaaaaa3)
  })

  it('sends selected elements to back', () => {
    const doc = frozen(makeDoc())
    const next = sendElementsToBack(doc, ['e_aaaaaaa4'], LATER)
    expect(sortedElementIdsByZ(next)).toEqual([
      'e_aaaaaaa4',
      'e_aaaaaaa1',
      'e_aaaaaaa2',
      'e_aaaaaaa3',
    ])
  })

  it('moves one step forward/backward past one unselected neighbor', () => {
    const doc = frozen(makeDoc())
    expect(sortedElementIdsByZ(bringElementsForward(doc, ['e_aaaaaaa1'], LATER))).toEqual([
      'e_aaaaaaa2',
      'e_aaaaaaa1',
      'e_aaaaaaa3',
      'e_aaaaaaa4',
    ])
    expect(sortedElementIdsByZ(sendElementsBackward(doc, ['e_aaaaaaa3'], LATER))).toEqual([
      'e_aaaaaaa1',
      'e_aaaaaaa3',
      'e_aaaaaaa2',
      'e_aaaaaaa4',
    ])
  })

  it('returns the same reference when order would not change', () => {
    const doc = frozen(makeDoc())
    expect(bringElementsToFront(doc, ['e_aaaaaaa4'], LATER)).toBe(doc)
    expect(sendElementsToBack(doc, ['e_aaaaaaa1'], LATER)).toBe(doc)
    expect(bringElementsForward(doc, ['e_aaaaaaa4'], LATER)).toBe(doc)
  })

  it('produces unique z keys even when the file has duplicate or invalid keys', () => {
    const doc: CanvasJson = frozen({
      schema: CANVAS_SCHEMA_VERSION,
      elements: {
        e_aaaaaaa1: text('a0'),
        e_aaaaaaa2: text('a0'),
        e_aaaaaaa3: text('zz!'),
      },
    })
    const next = bringElementsToFront(doc, ['e_aaaaaaa1'], LATER)
    const zs = Object.values(next.elements).map((e) => e.z)
    expect(new Set(zs).size).toBe(3)
    expect(sortedElementIdsByZ(next).at(-1)).toBe('e_aaaaaaa1')
  })
})

describe('canvas-operations: text card style [T4.3, FR-CVS-05]', () => {
  it('updates bg/border tokens on text elements only', () => {
    const doc = frozen(makeDoc())
    const next = updateTextElementStyle(
      doc,
      ['e_aaaaaaa1', 'e_aaaaaaa3'],
      { bg: 'none', border: 'none' },
      LATER,
    )
    expect((next.elements.e_aaaaaaa1 as CanvasTextElement).style).toEqual({
      bg: 'none',
      border: 'none',
    })
    expect(next.elements.e_aaaaaaa3).toBe(doc.elements.e_aaaaaaa3)
  })

  it('rejects non-token values such as raw hex', () => {
    const doc = frozen(makeDoc())
    const next = updateTextElementStyle(
      doc,
      ['e_aaaaaaa1'],
      { bg: '#ff0000' as unknown as 'auto' },
      LATER,
    )
    expect(next).toBe(doc)
  })
})

describe('toggleTextElementsMark (FR-TXT-05) [T4.5]', () => {
  function boldDoc(value: string, bold: boolean): TipTapDoc {
    return {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: value, ...(bold ? { marks: [{ type: 'bold' }] } : {}) }],
        },
      ],
    }
  }

  function docWith(aBold: boolean, bBold: boolean): CanvasJson {
    const base = makeDoc()
    return {
      ...base,
      elements: {
        ...base.elements,
        e_aaaaaaa1: text('a0', { content: boldDoc('a', aBold), updatedAt: LATER }),
        e_aaaaaaa2: text('a1', { content: boldDoc('b', bBold), updatedAt: LATER }),
      },
    }
  }

  const isBold = (doc: CanvasJson, id: string) =>
    JSON.stringify((doc.elements[id] as CanvasTextElement).content).includes('"bold"')

  it('adds the mark to every selected box unless all of them already have it', () => {
    const ids = ['e_aaaaaaa1', 'e_aaaaaaa2', 'e_aaaaaaa3']
    const mixed = toggleTextElementsMark(docWith(true, false), ids, 'bold', NOW)
    expect(isBold(mixed, 'e_aaaaaaa1')).toBe(true)
    expect(isBold(mixed, 'e_aaaaaaa2')).toBe(true)
    // Unchanged box keeps its timestamp; the image is untouched.
    expect(mixed.elements.e_aaaaaaa1!.updatedAt).toBe(LATER)
    expect(mixed.elements.e_aaaaaaa2!.updatedAt).toBe(NOW)
    expect(mixed.elements.e_aaaaaaa3).toEqual(makeDoc().elements.e_aaaaaaa3)

    const cleared = toggleTextElementsMark(mixed, ids, 'bold', NOW)
    expect(isBold(cleared, 'e_aaaaaaa1')).toBe(false)
    expect(isBold(cleared, 'e_aaaaaaa2')).toBe(false)
  })

  it('ignores images and unknown ids, and is a no-op without text targets', () => {
    const doc = docWith(false, false)
    expect(toggleTextElementsMark(doc, ['e_missing1', 'e_aaaaaaa3'], 'italic', NOW)).toBe(doc)
  })
})

describe('addImageElements [T4.8, FR-IMG-01, FR-IMG-02, FR-IMG-03]', () => {
  const imported = (n: number) => ({
    asset: `assets/${String(n).padStart(16, '0')}.webp`,
    nw: 1920,
    nh: 1080,
  })

  it('adds images at min(nw, 480) wide, the first centered on the anchor, cascading corners by 24 px, on top', () => {
    const doc = makeDoc()
    const result = addImageElements(
      doc,
      [imported(1), { asset: 'assets/aaaaaaaaaaaaaaaa.png', nw: 200, nh: 100 }],
      {
        anchor: { x: 1000, y: 500 },
        align: 'center',
        now: LATER,
      },
    )
    expect(result.newIds).toHaveLength(2)
    const [a, b] = result.newIds.map((id) => result.doc.elements[id] as CanvasImageElement)
    expect(a).toMatchObject({
      type: 'image',
      x: 760,
      y: 365,
      w: 480,
      h: 270,
      nw: 1920,
      nh: 1080,
      updatedAt: LATER,
    })
    expect(a!.asset).toBe('assets/0000000000000001.webp')
    expect(b).toMatchObject({ x: 760 + 24, y: 365 + 24, w: 200, h: 100 })
    expect(a!.alt).toBeUndefined()
    const order = sortedElementIdsByZ(result.doc)
    expect(order.slice(-2)).toEqual(result.newIds)
    expect(doc.elements[result.newIds[0]!]).toBeUndefined() // input untouched
  })

  it('places images by their top-left corner beside a box', () => {
    const result = addImageElements(makeDoc(), [imported(2)], {
      anchor: { x: 300.4, y: 40.6 },
      align: 'top-left',
      now: LATER,
    })
    expect(result.doc.elements[result.newIds[0]!]).toMatchObject({ x: 300, y: 41 })
  })

  it('returns the same document when nothing is added', () => {
    const doc = makeDoc()
    expect(
      addImageElements(doc, [], { anchor: { x: 0, y: 0 }, align: 'center', now: LATER }),
    ).toEqual({
      doc,
      newIds: [],
    })
  })
})
