import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { IMAGE_MAX_INPUT_BYTES } from '@/domain/image/image-input'
import {
  processImageFile,
  type DecodedImage,
  type ImageCodec,
} from '@/features/canvas/image-pipeline'

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_HEADER = [0xff, 0xd8, 0xff, 0xe0]

function fileOf(header: number[], size: number, type = 'application/octet-stream'): Blob {
  const data = new Uint8Array(size)
  data.set(header)
  for (let i = header.length; i < size; i++) data[i] = i % 251
  return new Blob([data], { type })
}

function gifOf(width: number, height: number, size = 64): Blob {
  const data = new Uint8Array(size)
  data.set([...'GIF89a'].map((c) => c.charCodeAt(0)))
  data.set([width & 255, width >> 8, height & 255, height >> 8], 6)
  return new Blob([data], { type: 'image/gif' })
}

function fakeCodec(opts: {
  width: number
  height: number
  encodedSize?: (mime: string, w: number, h: number) => number
  webpSupported?: boolean
  decodeFails?: boolean
}): ImageCodec & { encode: ReturnType<typeof vi.fn>; closed: () => number } {
  let closed = 0
  const encode = vi.fn(async (_img: DecodedImage, w: number, h: number, mime: string) => {
    const actual = mime === 'image/webp' && opts.webpSupported === false ? 'image/png' : mime
    const size = opts.encodedSize?.(actual, w, h) ?? 100
    return new Blob([new Uint8Array(size).fill(w % 256)], { type: actual })
  })
  return {
    decode: async () => {
      if (opts.decodeFails) throw new Error('bad image')
      return { width: opts.width, height: opts.height, close: () => void closed++ }
    },
    encode,
    closed: () => closed,
  }
}

const sha16 = async (blob: Blob) =>
  createHash('sha256')
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest('hex')
    .slice(0, 16)

describe('image pipeline [T4.8, FR-IMG-03]', () => {
  it('downscales large images to 1920 px and encodes WebP 0.85 named by content hash', async () => {
    const codec = fakeCodec({ width: 4000, height: 3000 })
    const result = await processImageFile(fileOf(PNG_HEADER, 5000, 'image/png'), { codec })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(codec.encode).toHaveBeenCalledWith(expect.anything(), 1920, 1440, 'image/webp', 0.85)
    expect(result.image.kind).toBe('webp')
    expect(result.image.nw).toBe(1920)
    expect(result.image.nh).toBe(1440)
    expect(result.image.blob.type).toBe('image/webp')
    expect(result.image.path).toBe(`assets/${await sha16(result.image.blob)}.webp`)
    expect(codec.closed()).toBe(1)
  })

  it('keeps the original when the compressed result is not smaller and no resize is needed', async () => {
    const original = fileOf(PNG_HEADER, 400, 'image/png')
    const codec = fakeCodec({ width: 100, height: 80, encodedSize: () => 400 })
    const result = await processImageFile(original, { codec })
    expect(result.ok && result.image.kind).toBe('png')
    if (!result.ok) return
    expect(result.image.blob.size).toBe(400)
    expect(result.image.blob.type).toBe('image/png')
    expect({ nw: result.image.nw, nh: result.image.nh }).toEqual({ nw: 100, nh: 80 })
    expect(result.image.path).toBe(`assets/${await sha16(original)}.png`)
  })

  it('uses the WebP result when it is smaller even without resizing', async () => {
    const codec = fakeCodec({ width: 100, height: 80, encodedSize: () => 50 })
    const result = await processImageFile(fileOf(JPEG_HEADER, 400), { codec })
    expect(result.ok && result.image.kind).toBe('webp')
  })

  it('falls back to the original format (resize only) when WebP cannot be encoded', async () => {
    const codec = fakeCodec({ width: 3840, height: 2160, webpSupported: false })
    const result = await processImageFile(fileOf(JPEG_HEADER, 5000), { codec })
    expect(codec.encode).toHaveBeenLastCalledWith(expect.anything(), 1920, 1080, 'image/jpeg', 0.85)
    expect(result.ok && result.image.kind).toBe('jpeg')
    if (!result.ok) return
    expect(result.image.path).toMatch(/^assets\/[0-9a-f]{16}\.jpg$/)
    expect(result.image.nw).toBe(1920)

    const small = fakeCodec({ width: 300, height: 200, webpSupported: false })
    const kept = await processImageFile(fileOf(PNG_HEADER, 900), { codec: small })
    expect(kept.ok && kept.image.kind).toBe('png')
    expect(kept.ok && kept.image.blob.size).toBe(900)
  })

  it('keeps GIFs as they are (no decode or re-encode) and warns above 10 MB', async () => {
    const codec = fakeCodec({ width: 1, height: 1 })
    const decode = vi.spyOn(codec, 'decode')
    const gif = gifOf(320, 240)
    const result = await processImageFile(gif, { codec })
    expect(decode).not.toHaveBeenCalled()
    expect(codec.encode).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      ok: true,
      image: { kind: 'gif', nw: 320, nh: 240, warning: null },
    })
    if (!result.ok) return
    expect(result.image.blob.size).toBe(gif.size)

    const big = gifOf(10, 10, 10 * 1024 * 1024 + 1)
    const warned = await processImageFile(big, { codec })
    expect(warned.ok && warned.image.warning).toBe('large_gif')
  })

  it('rejects SVG, unknown types, oversized files, and undecodable images', async () => {
    const codec = fakeCodec({ width: 10, height: 10 })
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/png' })
    expect(await processImageFile(svg, { codec })).toEqual({ ok: false, reason: 'svg' })
    expect(await processImageFile(new Blob(['hello']), { codec })).toEqual({
      ok: false,
      reason: 'unsupported',
    })
    const huge = fileOf(PNG_HEADER, 16)
    Object.defineProperty(huge, 'size', { value: IMAGE_MAX_INPUT_BYTES + 1 })
    expect(await processImageFile(huge, { codec })).toEqual({ ok: false, reason: 'too_large' })
    const broken = fakeCodec({ width: 1, height: 1, decodeFails: true })
    expect(await processImageFile(fileOf(PNG_HEADER, 64), { codec: broken })).toEqual({
      ok: false,
      reason: 'decode_failed',
    })
  })

  it('gives identical bytes the same asset path', async () => {
    const codec = fakeCodec({ width: 100, height: 80, encodedSize: () => 999 })
    const a = await processImageFile(fileOf(PNG_HEADER, 300), { codec })
    const b = await processImageFile(fileOf(PNG_HEADER, 300), { codec })
    expect(a.ok && b.ok && a.image.path === b.image.path).toBe(true)
  })
})
