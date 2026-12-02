import type { Node } from '@xyflow/react'
import { generateKeyBetween } from 'fractional-indexing'
import {
  CANVAS_SCHEMA_VERSION,
  type CanvasElement,
  type CanvasImageElement,
  type CanvasJson,
  type CanvasStyleToken,
  type CanvasTextElement,
  type TipTapDoc,
} from '@/domain/schema'

export const DEFAULT_TEXT_BOX_WIDTH = 320

export interface CanvasTextNodeData extends Record<string, unknown> {
  readonly elementId: string
  readonly element: CanvasTextElement
  /** `true` while this element hosts the single live editor (rendered in a viewport portal). */
  readonly isEditing?: boolean
}

export interface CanvasImageNodeData extends Record<string, unknown> {
  readonly elementId: string
  readonly element: CanvasImageElement
}

export type CanvasTextFlowNode = Node<CanvasTextNodeData, 'canvasText'>
export type CanvasImageFlowNode = Node<CanvasImageNodeData, 'canvasImage'>
export type CanvasFlowNode = CanvasTextFlowNode | CanvasImageFlowNode

const ELEMENT_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

function compareLex(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/**
 * Maps a `CanvasJson` v2 document into React Flow nodes sorted deterministically by `(z, id)`.
 */
export function canvasDocToFlowNodes(doc: CanvasJson): CanvasFlowNode[] {
  const entries = Object.entries(doc.elements).sort(([idA, elA], [idB, elB]) => {
    const byZ = compareLex(elA.z, elB.z)
    return byZ !== 0 ? byZ : compareLex(idA, idB)
  })

  return entries.map(([id, element], index) => {
    const zIndex = index + 1
    const cached = baseNodeCache.get(element)
    if (cached && cached.id === id && cached.zIndex === zIndex) return cached
    const node = buildFlowNode(id, element, zIndex)
    baseNodeCache.set(element, node)
    return node
  })
}

// Elements are immutable (new reference on every edit), so a node built for an element can be reused
// while its z position is unchanged. Stable node objects let React Flow skip re-adopting (and
// re-measuring) untouched nodes on every document change (`FR-CVS-08`).
const baseNodeCache = new WeakMap<CanvasElement, CanvasFlowNode>()

function buildFlowNode(id: string, element: CanvasElement, zIndex: number): CanvasFlowNode {
  if (element.type === 'text') {
    const scale = element.textScale ?? 1
    return {
      id,
      type: 'canvasText',
      position: { x: element.x, y: element.y },
      zIndex,
      data: { elementId: id, element },
      style: { width: Math.round(element.w * scale) },
    }
  }
  return {
    id,
    type: 'canvasImage',
    position: { x: element.x, y: element.y },
    zIndex,
    data: { elementId: id, element },
    style: { width: element.w, height: element.h },
  }
}

export interface NodeSize {
  readonly width: number
  readonly height: number
}

export interface FlowNodeDecorations {
  readonly selected: ReadonlySet<string>
  /** Live (uncommitted) drag positions. */
  readonly positions: ReadonlyMap<string, { readonly x: number; readonly y: number }>
  /** Live (uncommitted) resize sizes. */
  readonly sizes: ReadonlyMap<string, NodeSize>
  /** Last DOM-measured sizes reported by React Flow. */
  readonly measured: ReadonlyMap<string, NodeSize>
  readonly editingId: string | null
}

export const EDIT_DRAG_HANDLE_SELECTOR = '.knovites-drag-handle'

interface DecoratedEntry {
  readonly selected: boolean
  readonly position: unknown
  readonly size: unknown
  readonly measured: unknown
  readonly editing: boolean
  readonly node: CanvasFlowNode
}

const decoratedCache = new WeakMap<CanvasFlowNode, DecoratedEntry>()

/**
 * Applies view state (selection, live gesture geometry, measured size, edit flag) to base nodes.
 * Returns the same object for the same inputs: a node object without `measured` makes React Flow
 * hide and re-measure it for a frame, which broke double-click after selection (`FR-CVS-04`).
 */
export function decorateFlowNodes(
  baseNodes: ReadonlyArray<CanvasFlowNode>,
  decor: FlowNodeDecorations,
): CanvasFlowNode[] {
  return baseNodes.map((node) => {
    const selected = decor.selected.has(node.id) || decor.editingId === node.id
    const position = decor.positions.get(node.id)
    const size = decor.sizes.get(node.id)
    const measured = decor.measured.get(node.id)
    const editing = decor.editingId === node.id && node.type === 'canvasText'
    if (!selected && !position && !size && !measured && !editing) return node

    const cached = decoratedCache.get(node)
    if (
      cached &&
      cached.selected === selected &&
      cached.position === position &&
      cached.size === size &&
      cached.measured === measured &&
      cached.editing === editing
    ) {
      return cached.node
    }

    const decorated = {
      ...node,
      selected,
      position: position ?? node.position,
      ...(measured ? { measured } : {}),
      style: size
        ? node.type === 'canvasImage'
          ? { width: size.width, height: size.height }
          : { width: size.width }
        : node.style,
      ...(editing
        ? { data: { ...node.data, isEditing: true }, dragHandle: EDIT_DRAG_HANDLE_SELECTOR }
        : {}),
    } as CanvasFlowNode
    decoratedCache.set(node, { selected, position, size, measured, editing, node: decorated })
    return decorated
  })
}

export function createPlainTextDoc(text: string): TipTapDoc {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: text.length > 0 ? [{ type: 'text', text }] : [],
      },
    ],
  }
}

export function isTipTapDocEmpty(doc: TipTapDoc): boolean {
  const walk = (nodes?: TipTapDoc['content']): boolean => {
    if (!nodes || nodes.length === 0) return true
    for (const node of nodes) {
      if (node.text && node.text.trim().length > 0) return false
      if (node.content && !walk(node.content)) return false
    }
    return true
  }
  return walk(doc.content)
}

export function generateCanvasElementId(existingIds: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    let suffix = ''
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(8)
      crypto.getRandomValues(bytes)
      for (let i = 0; i < 8; i += 1) {
        suffix += ELEMENT_ID_ALPHABET[bytes[i]! % ELEMENT_ID_ALPHABET.length]!
      }
    } else {
      const seed = (Date.now() + attempt * 9973).toString(36).padStart(8, '0').slice(-8)
      suffix = seed.replace(/[^a-z0-9]/g, '0')
    }
    const candidate = `e_${suffix}`
    if (!existingIds.has(candidate)) {
      return candidate
    }
  }
  let counter = existingIds.size + 1
  while (existingIds.has(`e_${counter.toString(36).padStart(8, '0')}`)) {
    counter += 1
  }
  return `e_${counter.toString(36).padStart(8, '0')}`
}

export function nextElementZOrder(doc: CanvasJson): string {
  let maxZ: string | null = null
  for (const el of Object.values(doc.elements)) {
    if (maxZ === null || compareLex(el.z, maxZ) > 0) {
      maxZ = el.z
    }
  }
  try {
    return generateKeyBetween(maxZ, null)
  } catch {
    return maxZ === null ? 'a0' : `${maxZ}1`
  }
}

export function addTextElementToCanvas(
  doc: CanvasJson,
  params: {
    readonly x: number
    readonly y: number
    readonly w?: number
    readonly text: string
    readonly bg?: CanvasStyleToken
    readonly border?: CanvasStyleToken
    readonly textScale?: number
    readonly now?: string
  },
): { readonly doc: CanvasJson; readonly elementId: string } {
  const existingIds = new Set(Object.keys(doc.elements))
  const elementId = generateCanvasElementId(existingIds)
  const now = params.now ?? new Date().toISOString()
  const nextElement: CanvasTextElement = {
    type: 'text',
    x: Math.round(params.x),
    y: Math.round(params.y),
    w: Math.round(params.w ?? DEFAULT_TEXT_BOX_WIDTH),
    z: nextElementZOrder(doc),
    ...(params.textScale !== undefined && params.textScale !== 1
      ? { textScale: params.textScale }
      : {}),
    style: {
      bg: params.bg ?? 'auto',
      border: params.border ?? 'auto',
    },
    content: createPlainTextDoc(params.text),
    updatedAt: now,
  }
  const nextElements: Record<string, CanvasElement> = {
    ...doc.elements,
    [elementId]: nextElement,
  }
  return {
    elementId,
    doc: {
      schema: CANVAS_SCHEMA_VERSION,
      elements: nextElements,
    },
  }
}

/**
 * Immutably replaces a text element's `content` with a brand new `TipTapDoc` and `CanvasJson` reference
 * so the `WeakMap`-based static renderer cache (`FR-TXT-08`) invalidates deterministically.
 */
export function updateTextElementContent(
  doc: CanvasJson,
  elementId: string,
  nextContent: TipTapDoc,
  now: string = new Date().toISOString(),
): CanvasJson {
  const existing = doc.elements[elementId]
  if (!existing || existing.type !== 'text') return doc
  if (
    existing.content === nextContent ||
    JSON.stringify(existing.content) === JSON.stringify(nextContent)
  ) {
    return doc
  }
  const updatedElement: CanvasTextElement = {
    ...existing,
    content: nextContent,
    updatedAt: now,
  }
  return {
    schema: CANVAS_SCHEMA_VERSION,
    elements: {
      ...doc.elements,
      [elementId]: updatedElement,
    },
  }
}
