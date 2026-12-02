import { describe, expect, it } from 'vitest'
import type { TipTapDoc } from '@/domain/schema'
import { isMarkOnWholeDoc, toggleMarkOnWholeDoc } from '@/features/canvas/rich-text-ops'

const doc: TipTapDoc = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [{ type: 'text', text: 'Title', marks: [{ type: 'bold' }] }],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'plain ' },
        { type: 'text', text: 'linked', marks: [{ type: 'link', attrs: { href: 'https://x.y' } }] },
      ],
    },
    { type: 'codeBlock', attrs: { language: 'c' }, content: [{ type: 'text', text: 'int x;' }] },
    { type: 'paragraph' },
  ],
}

function textMarks(d: TipTapDoc): string[][] {
  const out: string[][] = []
  const walk = (nodes?: TipTapDoc['content']) => {
    for (const n of nodes ?? []) {
      if (n.type === 'text') out.push((n.marks ?? []).map((m) => m.type))
      walk(n.content)
    }
  }
  walk(d.content)
  return out
}

describe('whole-box formatting (FR-TXT-05) [T4.5]', () => {
  it('adds the mark to every formattable text node when not all have it, skipping code blocks', () => {
    expect(isMarkOnWholeDoc(doc, 'bold')).toBe(false)
    const bold = toggleMarkOnWholeDoc(doc, 'bold')
    expect(textMarks(bold)).toEqual([['bold'], ['bold'], ['link', 'bold'], []])
    expect(isMarkOnWholeDoc(bold, 'bold')).toBe(true)
    // Immutable: the input is untouched.
    expect(textMarks(doc)).toEqual([['bold'], [], ['link'], []])
  })

  it('removes the mark everywhere when the whole box already has it', () => {
    const bold = toggleMarkOnWholeDoc(doc, 'bold')
    expect(textMarks(toggleMarkOnWholeDoc(bold, 'bold'))).toEqual([[], [], ['link'], []])
  })

  it('returns the same reference for a document without formattable text', () => {
    const empty: TipTapDoc = { type: 'doc', content: [{ type: 'paragraph' }] }
    expect(toggleMarkOnWholeDoc(empty, 'italic')).toBe(empty)
    expect(isMarkOnWholeDoc(empty, 'italic')).toBe(false)
  })

  it('never mixes inline code with other marks (ProseMirror `code` excludes all)', () => {
    const coded: TipTapDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a' },
            { type: 'text', text: 'b', marks: [{ type: 'code' }] },
          ],
        },
      ],
    }
    expect(textMarks(toggleMarkOnWholeDoc(coded, 'underline'))).toEqual([['underline'], ['code']])
    expect(isMarkOnWholeDoc(toggleMarkOnWholeDoc(coded, 'underline'), 'underline')).toBe(true)
  })
})
