import type { CanvasJson, TipTapDoc, TipTapNode } from '@/domain/schema'

/** Blocks end a line, so words of neighbouring blocks never join into one. */
const INLINE_TYPES: ReadonlySet<string> = new Set(['text', 'hardBreak'])

/** Plain text of a rich-text document: one line per block, hard breaks as line breaks. */
export function flattenDocText(doc: TipTapDoc): string {
  let out = ''
  const visit = (node: TipTapNode) => {
    if (node.type === 'text') out += node.text ?? ''
    else if (node.type === 'hardBreak') out += '\n'
    for (const child of node.content ?? []) visit(child)
    if (!INLINE_TYPES.has(node.type) && !out.endsWith('\n')) out += '\n'
  }
  for (const node of doc.content ?? []) visit(node)
  return out.trim()
}

/** Text of every text box, top to bottom then left to right (`FR-SRC-01`). */
export function flattenCanvasText(canvas: CanvasJson): string {
  return Object.values(canvas.elements)
    .flatMap((el) => (el.type === 'text' ? [el] : []))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((el) => flattenDocText(el.content))
    .filter((text) => text.length > 0)
    .join('\n')
}
