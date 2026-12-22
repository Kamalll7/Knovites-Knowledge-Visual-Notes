import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/**
 * Applies a caret move the browser made but has not reported yet. `End`/`Home`/arrow moves are native
 * and reach ProseMirror through the asynchronous `selectionchange` event; when the next key arrives
 * first (fast typing, or keys queued behind a busy main thread) ProseMirror would act on the old
 * selection, so `End` + `Enter` after selecting a line would delete that line. The same goes for focus
 * moving to the toolbar: the format would miss the text just selected. Call before a key is handled,
 * before a format is applied, and when the editor loses focus.
 */
export function syncPendingDomSelection(view: EditorView): void {
  const { selection } = view.state
  if (view.composing || !(selection instanceof TextSelection)) return
  const dom = view.dom.ownerDocument.getSelection()
  if (!dom?.anchorNode || !dom.focusNode) return
  if (!view.dom.contains(dom.anchorNode) || !view.dom.contains(dom.focusNode)) return
  let anchor: number
  let head: number
  try {
    anchor = view.posAtDOM(dom.anchorNode, dom.anchorOffset)
    head = view.posAtDOM(dom.focusNode, dom.focusOffset)
  } catch {
    return // The caret is somewhere without a document position (e.g. a code block's buttons).
  }
  const size = view.state.doc.content.size
  if (anchor < 0 || head < 0 || anchor > size || head > size) return
  const next = TextSelection.between(view.state.doc.resolve(anchor), view.state.doc.resolve(head))
  if (next.eq(selection)) return
  view.dispatch(view.state.tr.setSelection(next))
}
