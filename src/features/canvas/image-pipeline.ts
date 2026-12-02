import {
  IMAGE_KIND_MIME,
  IMAGE_SNIFF_BYTES,
  IMAGE_WEBP_QUALITY,
  assetPathForHash,
  fitWithinEdge,
  readGifSize,
  sniffImageKind,
  validateImageInput,
  type ImageKind,
  type ImageRejectReason,
} from '@/domain/image/image-input'

export interface DecodedImage {
  readonly width: number
  readonly height: number
  readonly close: () => void
}

/** Decoding/encoding backend; the browser one uses `createImageBitmap` + `OffscreenCanvas`. */
export interface ImageCodec {
  decode: (blob: Blob) => Promise<DecodedImage>
  /** Resolves with the encoded blob; its `type` tells which format the browser really produced. */
  encode: (
    image: DecodedImage,
    width: number,
    height: number,
    mime: string,
    quality: number,
  ) => Promise<Blob | null>
}

export interface ProcessedImage {
  readonly blob: Blob
  readonly kind: ImageKind
  /** `assets/<hash16>.<ext>` relative to the owner node folder. */
  readonly path: string
  readonly nw: number
  readonly nh: number
  readonly warning: 'large_gif' | null
}

export type ImageImportResult =
  | { readonly ok: true; readonly image: ProcessedImage }
  | { readonly ok: false; readonly reason: ImageRejectReason }

const KIND_BY_MIME: Readonly<Record<string, ImageKind>> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

async function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function finish(
  blob: Blob,
  kind: ImageKind,
  nw: number,
  nh: number,
  warning: 'large_gif' | null,
): Promise<ImageImportResult> {
  const typed =
    blob.type === IMAGE_KIND_MIME[kind] ? blob : new Blob([blob], { type: IMAGE_KIND_MIME[kind] })
  const path = assetPathForHash(await sha256Hex(typed), kind)
  return { ok: true, image: { blob: typed, kind, path, nw, nh, warning } }
}

/**
 * Image import pipeline (`FR-IMG-03`): magic-byte validation (SVG and > 25 MB rejected), decode,
 * downscale to 1920 px on the longest side, WebP 0.85 (original format when the browser cannot
 * encode WebP), compressed result only when smaller (or required by the resize), GIF kept as is.
 */
export async function processImageFile(
  file: Blob,
  deps: { readonly codec?: ImageCodec } = {},
): Promise<ImageImportResult> {
  const header = await readBytes(file.slice(0, IMAGE_SNIFF_BYTES))
  const check = validateImageInput({ kind: sniffImageKind(header), size: file.size })
  if (!check.ok) return check
  const codec = deps.codec ?? browserImageCodec

  if (check.kind === 'gif') {
    let size = readGifSize(header)
    if (!size) {
      try {
        const decoded = await codec.decode(file)
        size = { width: decoded.width, height: decoded.height }
        decoded.close()
      } catch {
        return { ok: false, reason: 'decode_failed' }
      }
    }
    return finish(file, 'gif', size.width, size.height, check.warning)
  }

  let image: DecodedImage
  try {
    image = await codec.decode(file)
  } catch {
    return { ok: false, reason: 'decode_failed' }
  }
  try {
    const target = fitWithinEdge(image.width, image.height)
    let encoded = await codec.encode(
      image,
      target.width,
      target.height,
      'image/webp',
      IMAGE_WEBP_QUALITY,
    )
    if (!encoded || KIND_BY_MIME[encoded.type] !== 'webp') {
      // No WebP encoder: resize only, in the original format.
      encoded = target.resized
        ? await codec.encode(
            image,
            target.width,
            target.height,
            IMAGE_KIND_MIME[check.kind],
            IMAGE_WEBP_QUALITY,
          )
        : null
    }
    const encodedKind = encoded ? KIND_BY_MIME[encoded.type] : undefined
    if (target.resized) {
      if (!encoded || !encodedKind) return { ok: false, reason: 'decode_failed' }
      return finish(encoded, encodedKind, target.width, target.height, null)
    }
    if (encoded && encodedKind && encoded.size < file.size) {
      return finish(encoded, encodedKind, target.width, target.height, null)
    }
    return finish(file, check.kind, image.width, image.height, null)
  } finally {
    image.close()
  }
}

const bitmaps = new WeakMap<DecodedImage, ImageBitmap>()

/** Browser codec: `createImageBitmap` decode, `OffscreenCanvas` (or `<canvas>`) encode. */
export const browserImageCodec: ImageCodec = {
  decode: async (blob) => {
    const bitmap = await createImageBitmap(blob)
    const image: DecodedImage = {
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    }
    bitmaps.set(image, bitmap)
    return image
  },
  encode: async (image, width, height, mime, quality) => {
    const bitmap = bitmaps.get(image)
    if (!bitmap) return null
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height)
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, width, height)
      return canvas.convertToBlob({ type: mime, quality })
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))
  },
}
