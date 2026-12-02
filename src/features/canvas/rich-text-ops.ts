import type { TipTapDoc } from '@/domain/schema'

/** Marks that can be toggled on a whole text box without entering edit mode (`FR-TXT-05`). */
export type WholeBoxMark = 'bold' | 'italic' | 'underline' | 'strike'

type TipTapNode = NonNullable<TipTapDoc['content']>[number]

/** Text inside code blocks and inline `code` marks cannot carry other marks (ProseMirror schema). */
function isFormattable(node: TipTapNode, inCodeBlock: boolean): boolean {
  return (
    node.type === 'text' &&
    !inCodeBlock &&
    !(node.marks ?? []).some((mark) => mark.type === 'code') &&
    typeof node.text === 'string' &&
    node.text.length > 0
  )
}

function visitFormattable(
  nodes: TipTapDoc['content'],
  inCodeBlock: boolean,
  visit: (node: TipTapNode) => void,
): void {
  for (const node of nodes ?? []) {
    if (isFormattable(node, inCodeBlock)) visit(node)
    visitFormattable(node.content, inCodeBlock || node.type === 'codeBlock', visit)
  }
}

/** `true` when every formattable text run of the box carries `mark` (and there is at least one). */
export function isMarkOnWholeDoc(doc: TipTapDoc, mark: WholeBoxMark): boolean {
  let total = 0
  let marked = 0
  visitFormattable(doc.content, false, (node) => {
    total += 1
    if ((node.marks ?? []).some((m) => m.type === mark)) marked += 1
  })
  return total > 0 && marked === total
}

function mapFormattable(
  nodes: TipTapDoc['content'],
  inCodeBlock: boolean,
  map: (node: TipTapNode) => TipTapNode,
): TipTapDoc['content'] {
  if (!nodes) return nodes
  let changed = false
  const next = nodes.map((node) => {
    let out = isFormattable(node, inCodeBlock) ? map(node) : node
    if (out.content) {
      const content = mapFormattable(out.content, inCodeBlock || out.type === 'codeBlock', map)
      if (content !== out.content) out = { ...out, content }
    }
    if (out !== node) changed = true
    return out
  })
  return changed ? next : nodes
}

/**
 * Adds (`on`) or removes a mark on every formattable run of the box (`FR-TXT-05`). Returns new
 * objects only where something changed (same reference when nothing did).
 */
export function setMarkOnWholeDoc(doc: TipTapDoc, mark: WholeBoxMark, on: boolean): TipTapDoc {
  const content = mapFormattable(doc.content, false, (node) => {
    const marks = node.marks ?? []
    const has = marks.some((m) => m.type === mark)
    if (on) return has ? node : { ...node, marks: [...marks, { type: mark }] }
    if (!has) return node
    const rest = marks.filter((m) => m.type !== mark)
    const next: TipTapNode = { ...node }
    if (rest.length > 0) next.marks = rest
    else delete next.marks
    return next
  })
  return content === doc.content ? doc : { ...doc, content }
}

/** Removes the mark when the whole box already has it, otherwise adds it everywhere. */
export function toggleMarkOnWholeDoc(doc: TipTapDoc, mark: WholeBoxMark): TipTapDoc {
  return setMarkOnWholeDoc(doc, mark, !isMarkOnWholeDoc(doc, mark))
}
