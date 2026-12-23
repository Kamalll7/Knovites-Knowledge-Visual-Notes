import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, CanvasJson, CanvasTextElement, NodeJson } from '@/domain/schema'
import { mergeCanvas } from '@/domain/merge/merge-canvas'
import { mergeNode } from '@/domain/merge/merge-node'

const T0 = '2026-12-01T00:00:00Z'
const T1 = '2026-12-02T00:00:00Z'
const T2 = '2026-12-03T00:00:00Z'

function text(patch: Partial<CanvasTextElement> = {}): CanvasTextElement {
  return {
    type: 'text',
    x: 0,
    y: 0,
    w: 320,
    z: 'a0',
    style: { bg: 'auto', border: 'auto' },
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    updatedAt: T0,
    ...patch,
  }
}

const said = (value: string): CanvasTextElement['content'] => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
})

const image = (patch: object = {}): CanvasElement => ({
  type: 'image',
  x: 0,
  y: 0,
  w: 400,
  h: 200,
  z: 'a1',
  asset: 'assets/3fa9c1d2e4b5a671.webp',
  nw: 800,
  nh: 400,
  updatedAt: T0,
  ...patch,
})

const canvas = (elements: Record<string, CanvasElement>): CanvasJson => ({ schema: 2, elements })
const E1 = 'e_aaaaaaaa'
const E2 = 'e_bbbbbbbb'

describe('mergeCanvas [T6.8, FR-CNF-01]', () => {
  const base = canvas({ [E1]: text() })

  it.each<[string, CanvasJson, CanvasJson, Record<string, CanvasElement>]>([
    [
      'the same change on both sides',
      canvas({ [E1]: text({ x: 5, updatedAt: T1 }) }),
      canvas({ [E1]: text({ x: 5, updatedAt: T2 }) }),
      { [E1]: text({ x: 5, updatedAt: T2 }) },
    ],
    [
      'changed only here',
      canvas({ [E1]: text({ x: 5, updatedAt: T1 }) }),
      base,
      { [E1]: text({ x: 5, updatedAt: T1 }) },
    ],
    [
      'changed only on GitHub',
      base,
      canvas({ [E1]: text({ x: 5, updatedAt: T1 }) }),
      { [E1]: text({ x: 5, updatedAt: T1 }) },
    ],
    [
      'added on both sides',
      canvas({ [E1]: text(), [E2]: image() }),
      canvas({ [E1]: text(), e_cccccccc: text({ x: 9 }) }),
      { [E1]: text(), [E2]: image(), e_cccccccc: text({ x: 9 }) },
    ],
    ['deleted here', canvas({}), base, {}],
    ['deleted on GitHub', base, canvas({}), {}],
    [
      'deleted here while GitHub only touched the timestamp',
      canvas({}),
      canvas({ [E1]: text({ updatedAt: T2 }) }),
      {},
    ],
    [
      'different fields of one element',
      canvas({ [E1]: text({ x: 5, style: { bg: 'accent', border: 'auto' }, updatedAt: T1 }) }),
      canvas({ [E1]: text({ y: 7, content: said('hi'), updatedAt: T2 }) }),
      {
        [E1]: text({
          x: 5,
          y: 7,
          style: { bg: 'accent', border: 'auto' },
          content: said('hi'),
          updatedAt: T2,
        }),
      },
    ],
  ])('merges %s without a conflict', (_name, mine, theirs, elements) => {
    expect(mergeCanvas(base, mine, theirs)).toEqual({ doc: canvas(elements), conflicts: [] })
  })

  it('reports the same field changed differently and still merges the others', () => {
    const mine = canvas({ [E1]: text({ content: said('mine'), x: 5, updatedAt: T1 }) })
    const theirs = canvas({ [E1]: text({ content: said('theirs'), y: 7, updatedAt: T2 }) })
    const result = mergeCanvas(base, mine, theirs)
    const merged = text({ content: said('mine'), x: 5, y: 7, updatedAt: T2 })
    expect(result.doc.elements[E1]).toEqual(merged)
    expect(result.conflicts).toEqual([
      {
        elementId: E1,
        fields: ['content'],
        mine: merged,
        theirs: { ...merged, content: said('theirs') },
      },
    ])
  })

  it('reports delete against edit, in both directions, keeping the local side', () => {
    const edited = canvas({ [E1]: text({ x: 5 }) })
    const here = mergeCanvas(base, canvas({}), edited)
    expect(here.doc.elements).toEqual({})
    expect(here.conflicts).toEqual([
      { elementId: E1, fields: ['deleted'], mine: null, theirs: text({ x: 5 }) },
    ])
    const there = mergeCanvas(base, edited, canvas({}))
    expect(there.doc).toEqual(edited)
    expect(there.conflicts[0]).toMatchObject({ mine: text({ x: 5 }), theirs: null })
  })

  it('replaces an image file together with its natural size', () => {
    const from = canvas({ [E1]: image() })
    const swapped = { asset: 'assets/0000000000000000.png', nw: 10, nh: 20 }
    const result = mergeCanvas(
      from,
      canvas({ [E1]: image({ alt: 'mine' }) }),
      canvas({ [E1]: image(swapped) }),
    )
    expect(result).toEqual({
      doc: canvas({ [E1]: image({ ...swapped, alt: 'mine' }) }),
      conflicts: [],
    })
  })

  const element = fc
    .record({
      x: fc.integer({ min: 0, max: 2 }),
      y: fc.integer({ min: 0, max: 2 }),
      content: fc.constantFrom('a', 'b').map(said),
      updatedAt: fc.constantFrom(T0, T1, T2),
    })
    .map(text)
  const doc = fc
    .dictionary(fc.constantFrom(E1, E2, 'e_cccccccc'), element, { noNullPrototype: true })
    .map(canvas)

  it('obeys the identities, and mirrored inputs find the same conflicts', () => {
    fc.assert(
      fc.property(doc, doc, doc, (b, x, y) => {
        expect(mergeCanvas(b, x, x)).toEqual({ doc: x, conflicts: [] })
        expect(mergeCanvas(b, x, b)).toEqual({ doc: x, conflicts: [] })
        expect(mergeCanvas(b, b, y)).toEqual({ doc: y, conflicts: [] })
        const ids = (r: ReturnType<typeof mergeCanvas>) =>
          r.conflicts.map((c) => `${c.elementId}:${c.fields.join()}`).sort()
        expect(ids(mergeCanvas(b, x, y))).toEqual(ids(mergeCanvas(b, y, x)))
      }),
    )
  })
})

const LINK_A = '01JC8ZR1B2C3D4E5F6G7H8J9KM'
const LINK_B = '01JC8ZR1B2C3D4E5F6G7H8J9KN'

function node(patch: Partial<NodeJson> = {}): NodeJson {
  return {
    schema: 1,
    id: '01JC8ZQ4M7X2K9T5VB3N6D8RHW',
    title: 'ret2win',
    type: 'technique',
    status: 'none',
    tags: ['pwn', 'stack'],
    order: 'a1',
    color: null,
    links: [{ to: LINK_A }],
    createdAt: T0,
    updatedAt: T0,
    ...patch,
  }
}

describe('mergeNode [T6.8, FR-CNF-01]', () => {
  it('merges different fields, tag sets, and links, and takes the latest time', () => {
    const result = mergeNode(
      node(),
      node({ title: 'mine', tags: ['pwn', 'x'], links: [], updatedAt: T1 }),
      node({
        status: 'mastered',
        tags: ['y', 'pwn', 'stack'],
        links: [{ to: LINK_A }, { to: LINK_B, label: 'see' }],
        updatedAt: T2,
      }),
    )
    expect(result).toEqual({
      node: node({
        title: 'mine',
        status: 'mastered',
        tags: ['pwn', 'x', 'y'],
        links: [{ to: LINK_B, label: 'see' }],
        updatedAt: T2,
      }),
      conflicts: [],
    })
  })

  it.each([
    ['title', 'a', 'b'],
    ['type', 'lab', 'concept'],
    ['status', 'learning', 'mastered'],
    ['color', '#111111', '#222222'],
    ['order', 'a2', 'a3'],
  ] as const)('reports %s changed differently and keeps mine', (field, mine, theirs) => {
    const result = mergeNode(node(), node({ [field]: mine }), node({ [field]: theirs }))
    expect(result.node[field]).toBe(mine)
    expect(result.conflicts).toEqual([{ field, mine, theirs }])
  })

  it('reports different labels for one link, with the other links merged in both versions', () => {
    const result = mergeNode(
      node(),
      node({ links: [{ to: LINK_A, label: 'mine' }] }),
      node({ links: [{ to: LINK_A, label: 'theirs' }, { to: LINK_B }] }),
    )
    expect(result.conflicts).toEqual([
      {
        field: 'links',
        mine: [{ to: LINK_A, label: 'mine' }, { to: LINK_B }],
        theirs: [{ to: LINK_A, label: 'theirs' }, { to: LINK_B }],
      },
    ])
  })

  it('asks instead of dropping tags when the merged set is over the limit', () => {
    const many = (prefix: string) => Array.from({ length: 12 }, (_, i) => `${prefix}${i}`)
    const result = mergeNode(
      node({ tags: [] }),
      node({ tags: many('a') }),
      node({ tags: many('b') }),
    )
    expect(result.node.tags).toEqual(many('a'))
    expect(result.conflicts).toEqual([{ field: 'tags', mine: many('a'), theirs: many('b') }])
  })

  it('obeys the identities', () => {
    const tags = fc.uniqueArray(fc.constantFrom('a', 'b', 'c'))
    const links = fc.uniqueArray(
      fc.record({ to: fc.constantFrom(LINK_A, LINK_B), label: fc.constantFrom('p', 'q') }),
      { selector: (link) => link.to },
    )
    const any = fc
      .record({
        title: fc.constantFrom('a', 'b', 'c'),
        order: fc.constantFrom('a0', 'a1'),
        tags,
        links,
        updatedAt: fc.constantFrom(T0, T1),
      })
      .map(node)
    fc.assert(
      fc.property(any, any, any, (b, x, y) => {
        expect(mergeNode(b, x, x)).toEqual({ node: x, conflicts: [] })
        expect(mergeNode(b, x, b)).toEqual({ node: x, conflicts: [] })
        expect(mergeNode(b, b, y)).toEqual({ node: y, conflicts: [] })
      }),
    )
  })
})
