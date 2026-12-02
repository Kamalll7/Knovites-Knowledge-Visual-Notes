import type { JSONContent } from '@tiptap/core'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { useEffect, useRef } from 'react'
import { sanitizeEditorContent, type TipTapDoc } from '@/domain/schema'
import { CodeBlockView } from '@/features/canvas/code-block-view'
import { createStaticTipTapExtensions } from '@/features/canvas/tiptap-static-extensions'

// Same MIT extension set as the static renderer so edit mode and static mode are identical
// (`FR-TXT-08`); parse rules restrict pasted attributes to tokens / curated values (`FR-TXT-06`).
// The code block node view mirrors the static code block DOM (`FR-TXT-03`).
const EDITOR_EXTENSIONS = [...createStaticTipTapExtensions(), CodeBlockView]

export interface ActiveTextEditorProps {
  readonly elementId: string
  readonly initialDoc: TipTapDoc
  /** Called with the sanitized document after every content change. */
  readonly onChange: (doc: TipTapDoc) => void
  readonly onExit: () => void
  readonly onEditorChange: (editor: Editor | null) => void
}

/** Stops canvas-level handlers (React Flow pan/drag, window shortcuts) from seeing editor input. */
function stopPropagation(event: React.SyntheticEvent) {
  event.stopPropagation()
}

/**
 * The single live TipTap instance (`FR-TXT-08`): mounted only for the element being edited and
 * destroyed when edit mode ends. `Escape` exits; `Ctrl/Cmd+Z` stays inside ProseMirror history.
 */
export function ActiveTextEditor({
  elementId,
  initialDoc,
  onChange,
  onExit,
  onEditorChange,
}: ActiveTextEditorProps) {
  const onChangeRef = useRef(onChange)
  const onExitRef = useRef(onExit)
  const onEditorChangeRef = useRef(onEditorChange)
  useEffect(() => {
    onChangeRef.current = onChange
    onExitRef.current = onExit
    onEditorChangeRef.current = onEditorChange
  })

  const editor = useEditor({
    extensions: EDITOR_EXTENSIONS,
    content: initialDoc as JSONContent,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        'data-testid': `canvas-editor-${elementId}`,
        'aria-label': 'Text box editor',
        spellcheck: 'true',
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onExitRef.current()
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor: instance }) => {
      onChangeRef.current(sanitizeEditorContent(instance.getJSON()).doc)
    },
  })

  useEffect(() => {
    // Child effects (EditorContent mounting the view) have run. `focus('end')` places the caret
    // synchronously but focuses one frame later (rAF); focus the view now as well so the first
    // keystrokes after entering edit never reach the canvas shortcuts.
    editor.commands.focus('end', { scrollIntoView: false })
    editor.view.focus()
    onEditorChangeRef.current(editor)
    return () => onEditorChangeRef.current(null)
  }, [editor])

  return (
    <EditorContent
      editor={editor}
      className="knovites-active-editor nodrag nopan nowheel"
      onPointerDown={stopPropagation}
      onMouseDown={stopPropagation}
      onKeyDown={stopPropagation}
      onDoubleClick={stopPropagation}
    />
  )
}
