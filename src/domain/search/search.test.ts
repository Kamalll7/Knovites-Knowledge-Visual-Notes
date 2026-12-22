import { describe, expect, it } from 'vitest'
import { mulberry32 } from '@/domain/datasets/prng'
import type { CanvasJson, TipTapNode } from '@/domain/schema'
import { flattenCanvasText } from '@/domain/search/flatten-text'
import {
  SEARCH_RESULT_LIMIT,
  buildSnippet,
  createSearchIndex,
  type SearchDocument,
} from '@/domain/search/search-index'

const text = (value: string): TipTapNode => ({ type: 'text', text: value })
const block = (type: TipTapNode['type'], ...content: TipTapNode[]): TipTapNode => ({
  type,
  content,
})
const box = (x: number, y: number, ...content: TipTapNode[]) => ({
  type: 'text' as const,
  x,
  y,
  w: 320,
  z: 'a0',
  style: { bg: 'auto' as const, border: 'auto' as const },
  content: { type: 'doc' as const, content },
  updatedAt: '2026-12-22T08:00:00Z',
})
const doc = (id: string, patch: Partial<SearchDocument> = {}): SearchDocument => ({
  id,
  title: id,
  tags: [],
  type: 'concept',
  body: '',
  ...patch,
})
const indexOf = (...upserts: SearchDocument[]) => {
  const index = createSearchIndex()
  index.apply({ upserts, removes: [] })
  return index
}
const ids = (hits: readonly { id: string }[]) => hits.map((hit) => hit.id)

describe('flattenCanvasText [FR-SRC-01]', () => {
  it('joins marks inside a word, separates blocks, and reads boxes top to bottom', () => {
    const canvas: CanvasJson = {
      schema: 2,
      elements: {
        e_bbbbbbb1: box(0, 200, block('paragraph', text('last'))),
        e_aaaaaaa1: box(
          400,
          0,
          block('heading', text('tc'), { ...text('ache'), marks: [{ type: 'bold' }] }),
          block('codeBlock', text('free(a);\nfree(b);')),
        ),
        e_ccccccc1: box(
          0,
          0,
          block(
            'bulletList',
            block('listItem', block('paragraph', text('one'))),
            block(
              'listItem',
              block('paragraph', text('two'), { type: 'hardBreak' }, text('three')),
            ),
          ),
          block('paragraph'),
        ),
        e_ddddddd1: {
          type: 'image',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          z: 'a1',
          asset: 'assets/0123456789abcdef.png',
          nw: 10,
          nh: 10,
          updatedAt: '2026-12-22T08:00:00Z',
        },
      },
    }
    expect(flattenCanvasText(canvas)).toBe('one\ntwo\nthree\ntcache\nfree(a);\nfree(b);\nlast')
    expect(flattenCanvasText({ schema: 2, elements: {} })).toBe('')
  })
})

describe('createSearchIndex [FR-SRC-01, FR-SRC-03]', () => {
  it('ranks a title match over a tag match over a body match', () => {
    const index = indexOf(
      doc('body', { title: 'one', body: 'about heap things' }),
      doc('tag', { title: 'two', tags: ['heap'] }),
      doc('title', { title: 'heap' }),
      doc('none', { title: 'other' }),
    )
    expect(ids(index.search('heap'))).toEqual(['title', 'tag', 'body'])
  })

  it('finds by prefix, with a typo, by type, and without regard to case', () => {
    const index = indexOf(
      doc('a', { title: 'Tcache Poisoning', type: 'technique' }),
      doc('b', { title: 'Stack' }),
    )
    for (const query of ['tca', 'TCACHE', 'posioning', 'technique', 'poison tcache']) {
      expect(ids(index.search(query)), query).toEqual(['a'])
    }
    expect(index.search('tcache stack')).toEqual([])
    expect(index.search('  ... ')).toEqual([])
  })

  it('finds words glued to symbols and tabs in code, but does not guess numbers', () => {
    const index = indexOf(
      doc('a', { body: '#include <stdio.h>\n\tmov\trax, 0x3b\nglibc-2.35 port=1337' }),
      doc('b', { body: 'port=1338' }),
    )
    for (const query of ['stdio', 'rax', '0x3b', 'glibc 2.35', '1337']) {
      expect(ids(index.search(query)), query).toEqual(['a'])
    }
  })

  it('matches one or two letters as a prefix in titles, but only as a whole word in bodies', () => {
    const index = indexOf(
      doc('title', { title: 'Rmdir notes' }),
      doc('word', { title: 'x', body: 'never rm this' }),
      doc('prefix', { title: 'y', body: 'rmdir' }),
    )
    expect(ids(index.search('rm')).sort()).toEqual(['title', 'word'])
    expect(ids(index.search('ne'))).toEqual([])
    expect(ids(index.search('rm never'))).toEqual(['word'])
  })

  it('follows edits and removals', () => {
    const index = indexOf(doc('a', { body: 'alpha' }), doc('b', { body: 'alpha' }))
    index.apply({ upserts: [doc('a', { body: 'beta' })], removes: ['b', 'missing'] })
    expect(index.search('alpha')).toEqual([])
    expect(ids(index.search('beta'))).toEqual(['a'])
    expect(index.size).toBe(1)
  })

  it('adds a snippet only when the body matched', () => {
    const index = indexOf(
      doc('a', { title: 'heap', body: 'x' }),
      doc('b', { body: 'the heap grows' }),
    )
    const [first, second] = index.search('heap')
    expect(first).toEqual({ id: 'a' })
    expect(second!.snippet).toEqual([
      { text: 'the ', match: false },
      { text: 'heap', match: true },
      { text: ' grows', match: false },
    ])
  })

  it('caps results and stays fast for 2,000 nodes', () => {
    const rng = mulberry32(7)
    const words = Array.from({ length: 3000 }, (_, i) => `w${i.toString(36)}term`)
    const pick = () => words[Math.floor(rng() ** 2 * words.length)]!
    const index = indexOf(
      ...Array.from({ length: 2000 }, (_, i) =>
        doc(`n${i}`, {
          title: `${pick()} ${pick()} heap`,
          tags: ['pwn'],
          body: Array.from({ length: 150 }, pick).join(' '),
        }),
      ),
    )
    expect(index.search('heap')).toHaveLength(SEARCH_RESULT_LIMIT)
    const times = ['heap', 'w1', 'w', 'w1a', 'w1aterm pwn', 'hepa', 'w2bterm w3cterm'].map(
      (query) => {
        const runs = Array.from({ length: 5 }, () => {
          const start = performance.now()
          index.search(query)
          return performance.now() - start
        }).sort((a, b) => a - b)
        return { query, ms: Math.round(runs[2]! * 10) / 10 }
      },
    )
    const measuring = process.env.KNOVITES_PERF === '1'
    if (measuring) console.log(JSON.stringify(times))
    // The target is 50 ms (docs/perf.md §9). Timings only mean something on a quiet machine, so the
    // regular suite, which shares the CPU with other tests, only catches a runaway search.
    expect(Math.max(...times.map((t) => t.ms))).toBeLessThan(measuring ? 100 : 2000)
  })
})

describe('buildSnippet [FR-SRC-01]', () => {
  const flat = (parts: ReturnType<typeof buildSnippet>) =>
    parts?.map((p) => (p.match ? `[${p.text}]` : p.text)).join('')

  it('starts near the match, stays on one line, and marks whole words only', () => {
    const body = `${'lorem ipsum '.repeat(20)}then\n  Free the chunk, not carefree free ${'dolor '.repeat(40)}`
    const out = flat(buildSnippet(body, ['free']))!
    expect(out).toMatch(/^….* then \[Free\] the chunk, not carefree \[free\] dolor/)
    expect(out).toMatch(/…$/)
    expect(out.length).toBeLessThan(140)
  })

  it('treats terms literally and returns nothing without a match', () => {
    expect(buildSnippet('a.b', ['.'])).toBeUndefined()
    expect(buildSnippet('abc', [])).toBeUndefined()
    expect(buildSnippet('', ['x'])).toBeUndefined()
  })
})
