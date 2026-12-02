import { describe, expect, it } from 'vitest'
import {
  GIF_WARNING_BYTES,
  IMAGE_INITIAL_MAX_WIDTH,
  IMAGE_MAX_EDGE,
  IMAGE_MAX_INPUT_BYTES,
  assetPathForHash,
  fitWithinEdge,
  initialImageSize,
  readGifSize,
  sniffImageKind,
  validateImageInput,
} from '@/domain/image/image-input'

const bytes = (...values: number[]) => new Uint8Array(values)
const ascii = (text: string) => new TextEncoder().encode(text)

describe('image input validation [T4.8, FR-IMG-03]', () => {
  it('detects PNG, JPEG, GIF, WebP by magic bytes, not by name or MIME', () => {
    expect(sniffImageKind(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('png')
    expect(sniffImageKind(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('jpeg')
    expect(sniffImageKind(ascii('GIF89a......'))).toBe('gif')
    expect(sniffImageKind(ascii('GIF87a......'))).toBe('gif')
    expect(sniffImageKind(ascii('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toBe('webp')
    expect(sniffImageKind(ascii('RIFF\u0000\u0000\u0000\u0000WAVEfmt '))).toBeNull()
    expect(sniffImageKind(bytes(0x89, 0x50, 0x4e))).toBeNull()
    expect(sniffImageKind(bytes())).toBeNull()
    expect(sniffImageKind(ascii('BM......'))).toBeNull()
  })

  it('recognises SVG/XML text so it can be rejected explicitly', () => {
    expect(sniffImageKind(ascii('<svg xmlns="http://www.w3.org/2000/svg">'))).toBe('svg')
    expect(sniffImageKind(ascii('<?xml version="1.0"?><svg>'))).toBe('svg')
    expect(sniffImageKind(ascii('\ufeff  \n<svg>'))).toBe('svg')
    expect(sniffImageKind(ascii('<!-- c --><svg>'))).toBe('svg')
  })

  it('rejects SVG, unknown types, and files above 25 MB', () => {
    expect(IMAGE_MAX_INPUT_BYTES).toBe(25 * 1024 * 1024)
    expect(validateImageInput({ kind: 'svg', size: 10 })).toEqual({ ok: false, reason: 'svg' })
    expect(validateImageInput({ kind: null, size: 10 })).toEqual({
      ok: false,
      reason: 'unsupported',
    })
    expect(validateImageInput({ kind: 'png', size: IMAGE_MAX_INPUT_BYTES + 1 })).toEqual({
      ok: false,
      reason: 'too_large',
    })
    expect(validateImageInput({ kind: 'png', size: IMAGE_MAX_INPUT_BYTES })).toEqual({
      ok: true,
      kind: 'png',
      warning: null,
    })
    expect(validateImageInput({ kind: 'gif', size: GIF_WARNING_BYTES + 1 })).toEqual({
      ok: true,
      kind: 'gif',
      warning: 'large_gif',
    })
    expect(validateImageInput({ kind: 'gif', size: GIF_WARNING_BYTES })).toEqual({
      ok: true,
      kind: 'gif',
      warning: null,
    })
  })

  it('reads GIF logical screen size from the header', () => {
    expect(readGifSize(ascii('GIF89a'))).toBeNull()
    const header = new Uint8Array([...ascii('GIF89a'), 0x40, 0x01, 0xf0, 0x00, 0, 0, 0])
    expect(readGifSize(header)).toEqual({ width: 320, height: 240 })
    expect(readGifSize(new Uint8Array([...ascii('GIF89a'), 0, 0, 1, 0]))).toBeNull()
  })
})

describe('image sizing and naming [T4.8, FR-IMG-03, data-format §5.6]', () => {
  it('fits the longest side within 1920 px keeping the ratio', () => {
    expect(IMAGE_MAX_EDGE).toBe(1920)
    expect(fitWithinEdge(4000, 3000)).toEqual({ width: 1920, height: 1440, resized: true })
    expect(fitWithinEdge(1000, 5000)).toEqual({ width: 384, height: 1920, resized: true })
    expect(fitWithinEdge(1920, 1080)).toEqual({ width: 1920, height: 1080, resized: false })
    expect(fitWithinEdge(10, 10)).toEqual({ width: 10, height: 10, resized: false })
    expect(fitWithinEdge(5000, 1)).toEqual({ width: 1920, height: 1, resized: true })
  })

  it('starts elements at min(nw, 480) wide with the natural ratio', () => {
    expect(IMAGE_INITIAL_MAX_WIDTH).toBe(480)
    expect(initialImageSize(1920, 1080)).toEqual({ w: 480, h: 270 })
    expect(initialImageSize(200, 100)).toEqual({ w: 200, h: 100 })
    expect(initialImageSize(1000, 3)).toEqual({ w: 480, h: 1 })
  })

  it('names assets by the first 16 hex of SHA-256 plus the format extension', () => {
    const hash = '3fa9c1d2e4b5a671' + 'f'.repeat(48)
    expect(assetPathForHash(hash, 'webp')).toBe('assets/3fa9c1d2e4b5a671.webp')
    expect(assetPathForHash(hash, 'jpeg')).toBe('assets/3fa9c1d2e4b5a671.jpg')
    expect(assetPathForHash(hash.toUpperCase(), 'png')).toBe('assets/3fa9c1d2e4b5a671.png')
    expect(assetPathForHash(hash, 'gif')).toBe('assets/3fa9c1d2e4b5a671.gif')
    expect(() => assetPathForHash('xyz', 'png')).toThrow()
  })
})
