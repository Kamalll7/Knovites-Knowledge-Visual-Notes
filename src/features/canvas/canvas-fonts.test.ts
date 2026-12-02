import { generateJSON } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import {
  CANVAS_FONTS,
  findCanvasFont,
  normalizeCanvasFontFamily,
  normalizeCanvasFontSize,
  parseFontSizePx,
} from '@/features/canvas/canvas-fonts'
import { createStaticTipTapExtensions } from '@/features/canvas/tiptap-static-extensions'

describe('curated canvas fonts [T4.4, FR-TXT-01, FR-TXT-04]', () => {
  it('offers six fonts with Inter as the attribute-free default', () => {
    expect(CANVAS_FONTS.map((f) => f.label)).toEqual([
      'Inter',
      'Lora',
      'JetBrains Mono',
      'Caveat',
      'Space Grotesk',
      'Source Serif 4',
    ])
    expect(CANVAS_FONTS[0]!.css).toBeNull()
    expect(findCanvasFont(null).id).toBe('inter')
  })

  it('normalizes pasted font-family values to curated stacks and drops the rest', () => {
    expect(normalizeCanvasFontFamily('Lora, serif')).toBe(CANVAS_FONTS[1]!.css)
    expect(normalizeCanvasFontFamily("'JetBrains Mono Variable', monospace")).toBe(
      CANVAS_FONTS[2]!.css,
    )
    expect(normalizeCanvasFontFamily('"source serif 4"')).toBe(CANVAS_FONTS[5]!.css)
    expect(normalizeCanvasFontFamily('Inter')).toBeNull()
    expect(normalizeCanvasFontFamily('Comic Sans MS')).toBeNull()
    expect(normalizeCanvasFontFamily('')).toBeNull()
    expect(normalizeCanvasFontFamily(12)).toBeNull()
    expect(findCanvasFont(CANVAS_FONTS[3]!.css).id).toBe('caveat')
  })

  it('accepts bounded px sizes, converts rem/em, and rejects the rest', () => {
    expect(normalizeCanvasFontSize('18px')).toBe('18px')
    expect(normalizeCanvasFontSize('1.5rem')).toBe('24px')
    expect(normalizeCanvasFontSize('2em')).toBe('32px')
    expect(normalizeCanvasFontSize('7px')).toBeNull()
    expect(normalizeCanvasFontSize('201px')).toBeNull()
    expect(normalizeCanvasFontSize('12pt')).toBeNull()
    expect(normalizeCanvasFontSize('calc(1px)')).toBeNull()
    expect(parseFontSizePx(undefined)).toBe(16)
    expect(parseFontSizePx('20px')).toBe(20)
    expect(parseFontSizePx('junk')).toBe(16)
  })
})

describe('shared extension parse rules for pasted HTML [T4.4, FR-TXT-06]', () => {
  const extensions = createStaticTipTapExtensions()

  function marksOf(html: string) {
    const json = generateJSON(html, extensions) as {
      content?: Array<{ content?: Array<{ marks?: Array<{ type: string; attrs?: object }> }> }>
    }
    return json.content?.[0]?.content?.[0]?.marks ?? []
  }

  it('keeps curated fonts, bounded sizes, and semantic color tokens', () => {
    const marks = marksOf(
      '<p><span data-color-token="accent" style="color: red; font-family: Lora; font-size: 20px">x</span></p>',
    )
    const style = marks.find((m) => m.type === 'textStyle')
    expect(style?.attrs).toMatchObject({
      color: 'accent',
      fontFamily: CANVAS_FONTS[1]!.css,
      fontSize: '20px',
    })
  })

  it('drops raw hex colors, unknown fonts, and unsafe sizes from pasted HTML', () => {
    const marks = marksOf(
      '<p><span style="color: #ff0000; font-family: Papyrus; font-size: 900px">x</span><mark style="background: #f00">y</mark></p>',
    )
    const style = marks.find((m) => m.type === 'textStyle')
    expect(style?.attrs ?? {}).toMatchObject({ color: null, fontFamily: null, fontSize: null })
  })
})
