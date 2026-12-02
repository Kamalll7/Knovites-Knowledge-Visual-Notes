import { generateNKeysBetween } from 'fractional-indexing'
import {
  CANVAS_SCHEMA_VERSION,
  TEXT_SCALE_MAX,
  TEXT_SCALE_MIN,
  isCanvasStyleToken,
  parseCanvasJson,
  type CanvasElement,
  type CanvasImageElement,
  type CanvasJson,
  type CanvasStyleToken,
  type CanvasTextElement,
} from '@/domain/schema'
import { initialImageSize } from '@/domain/image/image-input'
import { generateCanvasElementId } from '@/features/canvas/canvas-model'
import {
  isMarkOnWholeDoc,
  setMarkOnWholeDoc,
  type WholeBoxMark,
} from '@/features/canvas/rich-text-ops'

/**
 * Pure, immutable canvas manipulation helpers (`T4.3`, `FR-CVS-03`, `FR-CVS-05`).
 *
 * Every mutation returns a brand new `CanvasJson` reference together with brand new references for
 * the touched elements, so the `WeakMap` static renderer cache (`FR-TXT-08`) stays valid. When an
 * operation changes nothing, the original `doc` reference is returned unchanged.
 */

/** Resize contract from Spike S2b (`docs/open-questions.md`, owner decision 2026-11-27). */
export const TEXT_RESIZE_POLICY = {
  minW: 160,
  maxW: 1200,
  minScale: TEXT_SCALE_MIN,
  maxScale: TEXT_SCALE_MAX,
} as const

export const IMAGE_RESIZE_POLICY = {
  minW: 80,
  minH: 60,
  maxW: 2000,
  maxH: 2000,
} as const

/** `FR-CVS-03`: duplicate & paste offset (20 px). */
export const CANVAS_PASTE_OFFSET = 20

export type CanvasIdFactory = (existingIds: ReadonlySet<string>) => string

const nowIso = () => new Date().toISOString()

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function withElements(elements: Record<string, CanvasElement>): CanvasJson {
  return { schema: CANVAS_SCHEMA_VERSION, elements }
}

function compareLex(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/** Element ids sorted bottom → top by `(z, id)` (same order as `canvasDocToFlowNodes`). */
export function sortedElementIdsByZ(doc: CanvasJson): string[] {
  return Object.entries(doc.elements)
    .sort(([idA, a], [idB, b]) => compareLex(a.z, b.z) || compareLex(idA, idB))
    .map(([id]) => id)
}

// ---------------------------------------------------------------------------------------------
// Move
// ---------------------------------------------------------------------------------------------

export interface CanvasPositionUpdate {
  readonly id: string
  readonly x: number
  readonly y: number
}

export function moveCanvasElements(
  doc: CanvasJson,
  updates: ReadonlyArray<CanvasPositionUpdate>,
  now: string = nowIso(),
): CanvasJson {
  let next: Record<string, CanvasElement> | null = null
  for (const update of updates) {
    const existing = (next ?? doc.elements)[update.id]
    if (!existing || !Number.isFinite(update.x) || !Number.isFinite(update.y)) continue
    const x = Math.round(update.x)
    const y = Math.round(update.y)
    if (x === existing.x && y === existing.y) continue
    next ??= { ...doc.elements }
    next[update.id] = { ...existing, x, y, updatedAt: now }
  }
  return next ? withElements(next) : doc
}

export function nudgeCanvasElements(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  dx: number,
  dy: number,
  now: string = nowIso(),
): CanvasJson {
  const updates: CanvasPositionUpdate[] = []
  for (const id of ids) {
    const el = doc.elements[id]
    if (el) updates.push({ id, x: el.x + dx, y: el.y + dy })
  }
  return moveCanvasElements(doc, updates, now)
}

// ---------------------------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------------------------

export type TextResizeMode = 'reflow' | 'scale'

export interface TextResizeParams {
  /** `reflow` = side handle (width only), `scale` = corner handle (`textScale`). */
  readonly mode: TextResizeMode
  readonly x: number
  readonly y: number
  /** Visual (on-canvas) width reported by the resize handle, i.e. `w * textScale`. */
  readonly width: number
}

function roundScale(value: number): number {
  return Math.round(value * 100) / 100
}

function normalizeTextScale(el: CanvasTextElement, scale: number): CanvasTextElement {
  if (scale === 1) {
    if (el.textScale === undefined) return el
    const copy: CanvasTextElement = { ...el }
    delete copy.textScale
    return copy
  }
  return { ...el, textScale: scale }
}

export function resizeTextElement(
  doc: CanvasJson,
  id: string,
  params: TextResizeParams,
  now: string = nowIso(),
): CanvasJson {
  const existing = doc.elements[id]
  if (!existing || existing.type !== 'text') return doc
  if (![params.x, params.y, params.width].every(Number.isFinite) || params.width <= 0) return doc

  const currentScale = existing.textScale ?? 1
  const x = Math.round(params.x)
  const y = Math.round(params.y)
  let nextEl: CanvasTextElement

  if (params.mode === 'reflow') {
    const w = Math.round(
      clamp(params.width / currentScale, TEXT_RESIZE_POLICY.minW, TEXT_RESIZE_POLICY.maxW),
    )
    nextEl = { ...existing, x, y, w }
  } else {
    const scale = roundScale(
      clamp(params.width / existing.w, TEXT_RESIZE_POLICY.minScale, TEXT_RESIZE_POLICY.maxScale),
    )
    nextEl = normalizeTextScale({ ...existing, x, y }, scale)
  }

  if (
    nextEl.x === existing.x &&
    nextEl.y === existing.y &&
    nextEl.w === existing.w &&
    nextEl.textScale === existing.textScale
  ) {
    return doc
  }
  return withElements({ ...doc.elements, [id]: { ...nextEl, updatedAt: now } })
}

export function setTextElementScale(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  scale: number,
  now: string = nowIso(),
): CanvasJson {
  if (!Number.isFinite(scale)) return doc
  const target = roundScale(clamp(scale, TEXT_RESIZE_POLICY.minScale, TEXT_RESIZE_POLICY.maxScale))
  let next: Record<string, CanvasElement> | null = null
  for (const id of ids) {
    const el = doc.elements[id]
    if (!el || el.type !== 'text' || (el.textScale ?? 1) === target) continue
    next ??= { ...doc.elements }
    next[id] = { ...normalizeTextScale(el, target), updatedAt: now }
  }
  return next ? withElements(next) : doc
}

export interface ImageResizeParams {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * Computes the final image size. Aspect ratio is locked by default and freed while `Shift` is held
 * (owner decision 2026-11-27, `FR-CVS-03`).
 */
export function computeImageSize(
  current: Pick<CanvasImageElement, 'w' | 'h'>,
  requested: { readonly width: number; readonly height: number },
  lockAspectRatio: boolean,
): { readonly w: number; readonly h: number } {
  const { minW, minH, maxW, maxH } = IMAGE_RESIZE_POLICY
  if (!lockAspectRatio) {
    return {
      w: Math.round(clamp(requested.width, minW, maxW)),
      h: Math.round(clamp(requested.height, minH, maxH)),
    }
  }
  const ratio = current.h > 0 ? current.w / current.h : 1
  // Width drives the size; the allowed width range is narrowed so the derived height stays in range.
  const lowW = Math.max(minW, minH * ratio)
  const highW = Math.min(maxW, maxH * ratio)
  const w = clamp(requested.width, lowW, Math.max(lowW, highW))
  return { w: Math.round(w), h: Math.round(w / ratio) }
}

export function resizeImageElement(
  doc: CanvasJson,
  id: string,
  params: ImageResizeParams,
  options: { readonly lockAspectRatio: boolean },
  now: string = nowIso(),
): CanvasJson {
  const existing = doc.elements[id]
  if (!existing || existing.type !== 'image') return doc
  if (![params.x, params.y, params.width, params.height].every(Number.isFinite)) return doc
  const { w, h } = computeImageSize(existing, params, options.lockAspectRatio)
  const x = Math.round(params.x)
  const y = Math.round(params.y)
  if (x === existing.x && y === existing.y && w === existing.w && h === existing.h) return doc
  return withElements({ ...doc.elements, [id]: { ...existing, x, y, w, h, updatedAt: now } })
}

// ---------------------------------------------------------------------------------------------
// Delete & duplicate
// ---------------------------------------------------------------------------------------------

export function deleteCanvasElements(doc: CanvasJson, ids: ReadonlyArray<string>): CanvasJson {
  const present = ids.filter((id) => id in doc.elements)
  if (present.length === 0) return doc
  const next = { ...doc.elements }
  for (const id of present) delete next[id]
  return withElements(next)
}

function topZ(doc: CanvasJson): string | null {
  const order = sortedElementIdsByZ(doc)
  const top = order.at(-1)
  return top === undefined ? null : doc.elements[top]!.z
}

function safeKeysAbove(maxZ: string | null, n: number): string[] {
  try {
    return generateNKeysBetween(maxZ, null, n)
  } catch {
    // Invalid fractional key in an externally edited file: fall back to keys appended after it.
    return Array.from(
      { length: n },
      (_, i) => `${maxZ ?? 'a'}${(i + 1).toString().padStart(3, '0')}`,
    )
  }
}

export interface InsertResult {
  readonly doc: CanvasJson
  readonly newIds: string[]
}

/**
 * Inserts deep copies of `sources` (in their bottom → top order) with fresh ids, a positional
 * offset, and z keys above the current maximum.
 */
function insertCopies(
  doc: CanvasJson,
  sources: ReadonlyArray<CanvasElement>,
  options: { readonly now: string; readonly offset: number; readonly idFactory: CanvasIdFactory },
): InsertResult {
  if (sources.length === 0) return { doc, newIds: [] }
  const keys = safeKeysAbove(topZ(doc), sources.length)
  const existing = new Set(Object.keys(doc.elements))
  const next = { ...doc.elements }
  const newIds: string[] = []
  sources.forEach((source, index) => {
    const id = options.idFactory(existing)
    existing.add(id)
    newIds.push(id)
    const copy = structuredClone(source)
    next[id] = {
      ...copy,
      x: Math.round(source.x + options.offset),
      y: Math.round(source.y + options.offset),
      z: keys[index]!,
      updatedAt: options.now,
    }
  })
  return { doc: withElements(next), newIds }
}

export function duplicateCanvasElements(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  options: {
    readonly now?: string
    readonly offset?: number
    readonly idFactory?: CanvasIdFactory
  } = {},
): InsertResult {
  const wanted = new Set(ids)
  const sources = sortedElementIdsByZ(doc)
    .filter((id) => wanted.has(id))
    .map((id) => doc.elements[id]!)
  return insertCopies(doc, sources, {
    now: options.now ?? nowIso(),
    offset: options.offset ?? CANVAS_PASTE_OFFSET,
    idFactory: options.idFactory ?? generateCanvasElementId,
  })
}

// ---------------------------------------------------------------------------------------------
// Clipboard (internal copy/paste between elements and nodes)
// ---------------------------------------------------------------------------------------------

/** Offset between images added together (cascade from the drop point, `FR-IMG-02`). */
export const IMAGE_CASCADE_OFFSET = 24

export interface ImportedImage {
  readonly asset: string
  readonly nw: number
  readonly nh: number
}

/**
 * Adds imported images on top of the canvas as one edit (`FR-IMG-01`..`FR-IMG-03`): `min(nw, 480)`
 * wide with the natural ratio; the first is centered on (or has its top-left corner at) the
 * anchor, each next one's corner 24 px further down-right.
 */
export function addImageElements(
  doc: CanvasJson,
  images: ReadonlyArray<ImportedImage>,
  options: {
    readonly anchor: { readonly x: number; readonly y: number }
    readonly align: 'center' | 'top-left'
    readonly now?: string
    readonly idFactory?: CanvasIdFactory
  },
): InsertResult {
  if (images.length === 0) return { doc, newIds: [] }
  const now = options.now ?? new Date().toISOString()
  const idFactory = options.idFactory ?? generateCanvasElementId
  const keys = safeKeysAbove(topZ(doc), images.length)
  const existing = new Set(Object.keys(doc.elements))
  const next = { ...doc.elements }
  const newIds: string[] = []
  // The first image is centered on (or starts at) the anchor; the rest cascade from its corner.
  const first = initialImageSize(images[0]!.nw, images[0]!.nh)
  const originX = options.align === 'center' ? options.anchor.x - first.w / 2 : options.anchor.x
  const originY = options.align === 'center' ? options.anchor.y - first.h / 2 : options.anchor.y
  images.forEach((image, index) => {
    const id = idFactory(existing)
    existing.add(id)
    newIds.push(id)
    const { w, h } = initialImageSize(image.nw, image.nh)
    const offset = index * IMAGE_CASCADE_OFFSET
    const element: CanvasImageElement = {
      type: 'image',
      x: Math.round(originX + offset),
      y: Math.round(originY + offset),
      w,
      h,
      z: keys[index]!,
      asset: image.asset,
      nw: image.nw,
      nh: image.nh,
      updatedAt: now,
    }
    next[id] = element
  })
  return { doc: withElements(next), newIds }
}

export const CANVAS_CLIPBOARD_MARKER = 'canvas-clipboard' as const
export const CANVAS_CLIPBOARD_MIME = 'application/x-knovites-canvas+json' as const

export interface CanvasClipboardPayload {
  readonly sourceNodeId: string
  /** Elements in bottom → top order (insertion order of the record). */
  readonly elements: Readonly<Record<string, CanvasElement>>
}

export function serializeCanvasClipboard(
  sourceNodeId: string,
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
): string {
  const wanted = new Set(ids)
  const elements: Record<string, CanvasElement> = {}
  for (const id of sortedElementIdsByZ(doc)) {
    if (wanted.has(id)) elements[id] = doc.elements[id]!
  }
  return JSON.stringify({ knovites: CANVAS_CLIPBOARD_MARKER, version: 1, sourceNodeId, elements })
}

/** Parses and validates a clipboard payload against the `canvas.json` v2 schema + sanitizer. */
export function parseCanvasClipboard(raw: string): CanvasClipboardPayload | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (record.knovites !== CANVAS_CLIPBOARD_MARKER || record.version !== 1) return null
  if (typeof record.sourceNodeId !== 'string') return null
  const parsed = parseCanvasJson({ schema: CANVAS_SCHEMA_VERSION, elements: record.elements })
  if (parsed.status !== 'ok') return null
  const order = Object.keys(record.elements as Record<string, unknown>)
  const elements: Record<string, CanvasElement> = {}
  for (const id of order) {
    const el = parsed.data.elements[id]
    if (el) elements[id] = el
  }
  if (Object.keys(elements).length === 0) return null
  return { sourceNodeId: record.sourceNodeId, elements }
}

export interface PasteResult extends InsertResult {
  /** Image assets referenced by the pasted elements (copied by the asset pipeline, `T4.8`). */
  readonly assets: ReadonlyArray<{ readonly sourceNodeId: string; readonly path: string }>
}

export function pasteCanvasElements(
  doc: CanvasJson,
  payload: CanvasClipboardPayload,
  options: {
    readonly now?: string
    /** 1 for the first paste, 2 for the second … (offset grows by 20 px per paste). */
    readonly offsetStep?: number
    readonly idFactory?: CanvasIdFactory
  } = {},
): PasteResult {
  const sources = Object.values(payload.elements)
  const result = insertCopies(doc, sources, {
    now: options.now ?? nowIso(),
    offset: CANVAS_PASTE_OFFSET * Math.max(0, options.offsetStep ?? 1),
    idFactory: options.idFactory ?? generateCanvasElementId,
  })
  const seen = new Set<string>()
  const assets: { sourceNodeId: string; path: string }[] = []
  for (const el of sources) {
    if (el.type === 'image' && !seen.has(el.asset)) {
      seen.add(el.asset)
      assets.push({ sourceNodeId: payload.sourceNodeId, path: el.asset })
    }
  }
  return { ...result, assets }
}

// ---------------------------------------------------------------------------------------------
// Z-order (fractional index, only the moved elements receive new keys)
// ---------------------------------------------------------------------------------------------

function applyOrder(
  doc: CanvasJson,
  currentOrder: ReadonlyArray<string>,
  nextOrder: ReadonlyArray<string>,
  moved: ReadonlySet<string>,
  now: string,
): CanvasJson {
  if (currentOrder.every((id, i) => nextOrder[i] === id)) return doc

  const keys = new Map<string, string>()
  try {
    // Unmoved elements keep their keys (still ascending); runs of moved elements get keys between
    // their fixed neighbors.
    let i = 0
    while (i < nextOrder.length) {
      if (!moved.has(nextOrder[i]!)) {
        i += 1
        continue
      }
      let j = i
      while (j < nextOrder.length && moved.has(nextOrder[j]!)) j += 1
      const lower = i > 0 ? doc.elements[nextOrder[i - 1]!]!.z : null
      const upper = j < nextOrder.length ? doc.elements[nextOrder[j]!]!.z : null
      const runKeys = generateNKeysBetween(lower, upper, j - i)
      for (let k = i; k < j; k += 1) keys.set(nextOrder[k]!, runKeys[k - i]!)
      i = j
    }
  } catch {
    // Duplicate or invalid keys from an external file: renormalize every element deterministically.
    keys.clear()
    const fresh = generateNKeysBetween(null, null, nextOrder.length)
    nextOrder.forEach((id, idx) => keys.set(id, fresh[idx]!))
  }

  const next = { ...doc.elements }
  for (const [id, z] of keys) {
    const el = next[id]!
    if (el.z !== z) next[id] = { ...el, z, updatedAt: now }
  }
  return withElements(next)
}

export function bringElementsToFront(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  now: string = nowIso(),
): CanvasJson {
  const selected = new Set(ids.filter((id) => id in doc.elements))
  const order = sortedElementIdsByZ(doc)
  const nextOrder = [
    ...order.filter((id) => !selected.has(id)),
    ...order.filter((id) => selected.has(id)),
  ]
  return applyOrder(doc, order, nextOrder, selected, now)
}

export function sendElementsToBack(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  now: string = nowIso(),
): CanvasJson {
  const selected = new Set(ids.filter((id) => id in doc.elements))
  const order = sortedElementIdsByZ(doc)
  const nextOrder = [
    ...order.filter((id) => selected.has(id)),
    ...order.filter((id) => !selected.has(id)),
  ]
  return applyOrder(doc, order, nextOrder, selected, now)
}

/** `]`: each selected element moves above its next unselected neighbor. */
export function bringElementsForward(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  now: string = nowIso(),
): CanvasJson {
  const selected = new Set(ids.filter((id) => id in doc.elements))
  const order = sortedElementIdsByZ(doc)
  const next = [...order]
  for (let i = next.length - 2; i >= 0; i -= 1) {
    if (selected.has(next[i]!) && !selected.has(next[i + 1]!)) {
      ;[next[i], next[i + 1]] = [next[i + 1]!, next[i]!]
    }
  }
  return applyOrder(doc, order, next, selected, now)
}

/** `[`: each selected element moves below its previous unselected neighbor. */
export function sendElementsBackward(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  now: string = nowIso(),
): CanvasJson {
  const selected = new Set(ids.filter((id) => id in doc.elements))
  const order = sortedElementIdsByZ(doc)
  const next = [...order]
  for (let i = 1; i < next.length; i += 1) {
    if (selected.has(next[i]!) && !selected.has(next[i - 1]!)) {
      ;[next[i], next[i - 1]] = [next[i - 1]!, next[i]!]
    }
  }
  return applyOrder(doc, order, next, selected, now)
}

// ---------------------------------------------------------------------------------------------
// Text card style (`FR-CVS-05`)
// ---------------------------------------------------------------------------------------------

export interface TextStylePatch {
  readonly bg?: CanvasStyleToken
  readonly border?: CanvasStyleToken
}

export function updateTextElementStyle(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  patch: TextStylePatch,
  now: string = nowIso(),
): CanvasJson {
  if (patch.bg !== undefined && !isCanvasStyleToken(patch.bg)) return doc
  if (patch.border !== undefined && !isCanvasStyleToken(patch.border)) return doc
  let next: Record<string, CanvasElement> | null = null
  for (const id of ids) {
    const el = doc.elements[id]
    if (!el || el.type !== 'text') continue
    const bg = patch.bg ?? el.style.bg
    const border = patch.border ?? el.style.border
    if (bg === el.style.bg && border === el.style.border) continue
    next ??= { ...doc.elements }
    next[id] = { ...el, style: { bg, border }, updatedAt: now }
  }
  return next ? withElements(next) : doc
}

/**
 * Applies a mark to the whole content of every selected text box (`FR-TXT-05`): removed everywhere
 * when all selected boxes already have it, otherwise added everywhere. Images are ignored.
 */
export function toggleTextElementsMark(
  doc: CanvasJson,
  ids: ReadonlyArray<string>,
  mark: WholeBoxMark,
  now: string = nowIso(),
): CanvasJson {
  const targets = ids.flatMap((id) => {
    const el = doc.elements[id]
    return el?.type === 'text' ? [[id, el] as const] : []
  })
  if (targets.length === 0) return doc
  const on = !targets.every(([, el]) => isMarkOnWholeDoc(el.content, mark))
  let next: Record<string, CanvasElement> | null = null
  for (const [id, el] of targets) {
    const content = setMarkOnWholeDoc(el.content, mark, on)
    if (content === el.content) continue
    next ??= { ...doc.elements }
    next[id] = { ...el, content, updatedAt: now }
  }
  return next ? withElements(next) : doc
}
