import { describe, expect, it } from 'vitest'
import { createSeededUlidGenerator } from '@/domain/datasets/prng'
import { parseNodeJson } from '@/domain/schema'
import {
  VIRTUAL_ROOT_ID,
  ancestorTitles,
  computeBacklinks,
  createNode,
  deleteNode,
  updateNodeMeta,
  type TreeState,
} from '@/domain/tree'

const now = '2026-12-22T08:00:00Z'

function build() {
  const generateId = createSeededUlidGenerator(3)
  let state: TreeState = { nodes: {}, rootIds: [] }
  const add = (title: string, parentId: string | null) => {
    const result = createNode(state, { title, parentId, now, generateId })
    if (!result.ok) throw new Error(result.message)
    state = result.state
    return result.nodeId
  }
  const pwn = add('PWN', null)
  const heap = add('Heap', pwn)
  const tcache = add('tcache', heap)
  const crypto = add('Crypto', null)
  return { state, pwn, heap, tcache, crypto }
}
const link = (state: TreeState, nodeId: string, links: { to: string; label?: string }[]) => {
  const result = updateNodeMeta(state, { nodeId, links, now: '2026-12-22T09:00:00Z' })
  if (!result.ok) throw new Error(result.message)
  return result
}

describe('cross-links in node.json [FR-LNK-01, FR-LNK-03]', () => {
  it('writes only the source node, trims labels, and drops empty ones', () => {
    const { state, heap, crypto, pwn } = build()
    const result = link(state, heap, [
      { to: crypto, label: '  see also ' },
      { to: pwn, label: '  ' },
    ])
    expect(result.changeset.upserts.map((file) => file.path)).toEqual(['pwn/heap/node.json'])
    const parsed = parseNodeJson(JSON.parse(result.changeset.upserts[0]!.content))
    expect(parsed).toMatchObject({
      status: 'ok',
      data: { links: [{ to: crypto, label: 'see also' }, { to: pwn }] },
    })
    // Other metadata edits keep the links.
    const renamed = updateNodeMeta(result.state, { nodeId: heap, status: 'learning', now })
    expect(renamed.ok && renamed.state.nodes[heap]!.meta.links).toHaveLength(2)
  })

  it('rejects links to itself, to non-IDs, long labels, and more than 100', () => {
    const { state, heap, crypto } = build()
    const id = createSeededUlidGenerator(9)
    for (const links of [
      [{ to: heap }],
      [{ to: VIRTUAL_ROOT_ID }],
      [{ to: crypto, label: 'x'.repeat(81) }],
      Array.from({ length: 101 }, () => ({ to: id() })),
    ]) {
      expect(updateNodeMeta(state, { nodeId: heap, links, now })).toMatchObject({
        ok: false,
        reason: 'invalid_meta',
      })
    }
  })

  it('keeps a link whose target was deleted', () => {
    const { state, heap, crypto } = build()
    const deleted = deleteNode(link(state, heap, [{ to: crypto }]).state, { nodeId: crypto })
    expect(deleted.ok && deleted.state.nodes[heap]!.meta.links).toEqual([{ to: crypto }])
  })
})

describe('computeBacklinks and ancestorTitles [FR-LNK-02]', () => {
  it('lists each source once, from links and canvas text, sorted by title with Home first', () => {
    const { state, pwn, heap, tcache, crypto } = build()
    const linked = link(link(state, tcache, [{ to: crypto, label: 'uses' }]).state, crypto, [
      { to: crypto === pwn ? heap : pwn },
    ]).state
    const canvas = {
      [VIRTUAL_ROOT_ID]: [crypto],
      [tcache]: [crypto],
      [heap]: [crypto, pwn],
      [crypto]: [crypto],
      gone: [crypto],
    }
    expect(computeBacklinks(linked, canvas, crypto)).toEqual([
      { sourceId: VIRTUAL_ROOT_ID },
      { sourceId: heap },
      { sourceId: tcache, label: 'uses' },
    ])
    expect(computeBacklinks(linked, canvas, tcache)).toEqual([])
  })

  it('lists ancestor titles from the top', () => {
    const { state, tcache, pwn } = build()
    expect(ancestorTitles(state, tcache)).toEqual(['PWN', 'Heap'])
    expect(ancestorTitles(state, pwn)).toEqual([])
    expect(ancestorTitles(state, 'missing')).toEqual([])
  })
})
