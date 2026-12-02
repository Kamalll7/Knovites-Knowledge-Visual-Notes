/**
 * Pure image input rules (`FR-IMG-03`, `data-format.md` §5.6): type detection by magic bytes,
 * size limits, target dimensions, and asset naming. No DOM, no IO.
 */

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp'
export type SniffedKind = ImageKind | 'svg'

export const IMAGE_MAX_INPUT_BYTES = 25 * 1024 * 1024
export const GIF_WARNING_BYTES = 10 * 1024 * 1024
export const IMAGE_MAX_EDGE = 1920
export const IMAGE_INITIAL_MAX_WIDTH = 480
export const IMAGE_WEBP_QUALITY = 0.85
/** Bytes needed by `sniffImageKind` / `readGifSize` (SVG detection looks a little further). */
export const IMAGE_SNIFF_BYTES = 512

export const IMAGE_KIND_EXTENSION: Readonly<Record<ImageKind, string>> = {
  png: 'png',
  jpeg: 'jpg',
  gif: 'gif',
  webp: 'webp',
}

export const IMAGE_KIND_MIME: Readonly<Record<ImageKind, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

const startsWith = (data: Uint8Array, signature: ReadonlyArray<number>, offset = 0): boolean =>
  data.length >= offset + signature.length && signature.every((b, i) => data[offset + i] === b)

const ascii = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0))

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff]
const GIF87 = ascii('GIF87a')
const GIF89 = ascii('GIF89a')
const RIFF = ascii('RIFF')
const WEBP = ascii('WEBP')

function looksLikeSvg(data: Uint8Array): boolean {
  let text = ''
  for (let i = 0; i < Math.min(data.length, IMAGE_SNIFF_BYTES); i++) {
    text += String.fromCharCode(data[i]!)
  }
  // UTF-8 BOM decoded byte-wise, then leading whitespace.
  const trimmed = text
    .replace(/^\u00ef\u00bb\u00bf/, '')
    .replace(/^\ufeff/, '')
    .trimStart()
  if (!trimmed.startsWith('<')) return false
  return /<svg[\s>]/i.test(trimmed) || /^<\?xml/i.test(trimmed)
}

/** Detects the image type from the first bytes of a file; `null` when unsupported. */
export function sniffImageKind(data: Uint8Array): SniffedKind | null {
  if (startsWith(data, PNG)) return 'png'
  if (startsWith(data, JPEG)) return 'jpeg'
  if (startsWith(data, GIF87) || startsWith(data, GIF89)) return 'gif'
  if (startsWith(data, RIFF) && startsWith(data, WEBP, 8)) return 'webp'
  if (looksLikeSvg(data)) return 'svg'
  return null
}

export type ImageRejectReason = 'svg' | 'unsupported' | 'too_large' | 'decode_failed'

export type ImageInputCheck =
  | { readonly ok: true; readonly kind: ImageKind; readonly warning: 'large_gif' | null }
  | { readonly ok: false; readonly reason: ImageRejectReason }

/** Applies the type and size rules to a sniffed file. */
export function validateImageInput(input: {
  readonly kind: SniffedKind | null
  readonly size: number
}): ImageInputCheck {
  if (input.kind === 'svg') return { ok: false, reason: 'svg' }
  if (input.kind === null) return { ok: false, reason: 'unsupported' }
  if (input.size > IMAGE_MAX_INPUT_BYTES) return { ok: false, reason: 'too_large' }
  const warning = input.kind === 'gif' && input.size > GIF_WARNING_BYTES ? 'large_gif' : null
  return { ok: true, kind: input.kind, warning }
}

/** GIF logical screen width/height (little endian, bytes 6–9); `null` when unreadable. */
export function readGifSize(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 10) return null
  const width = data[6]! | (data[7]! << 8)
  const height = data[8]! | (data[9]! << 8)
  return width > 0 && height > 0 ? { width, height } : null
}

/** Scales `width × height` so the longest side is at most `maxEdge`, keeping the ratio. */
export function fitWithinEdge(
  width: number,
  height: number,
  maxEdge: number = IMAGE_MAX_EDGE,
): { width: number; height: number; resized: boolean } {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return { width, height, resized: false }
  const scale = maxEdge / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  }
}

/** Initial element size: `min(nw, 480)` wide, natural ratio. */
export function initialImageSize(nw: number, nh: number): { w: number; h: number } {
  const w = Math.min(nw, IMAGE_INITIAL_MAX_WIDTH)
  return { w, h: Math.max(1, Math.round((w * nh) / nw)) }
}

/** `assets/<first 16 hex of SHA-256>.<ext>` for the given hex digest. */
export function assetPathForHash(sha256Hex: string, kind: ImageKind): string {
  const hex = sha256Hex.toLowerCase()
  if (!/^[0-9a-f]{16,}$/.test(hex)) throw new Error('Expected a hex SHA-256 digest')
  return `assets/${hex.slice(0, 16)}.${IMAGE_KIND_EXTENSION[kind]}`
}
