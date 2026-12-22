import type { Editor } from '@tiptap/react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TipTapDoc } from '@/domain/schema'
import { ActiveTextEditor } from '@/features/canvas/ActiveTextEditor'
import { createPlainTextDoc } from '@/features/canvas/canvas-model'

function setup(initial: TipTapDoc = createPlainTextDoc('Hello')) {
  const onChange = vi.fn<(doc: TipTapDoc) => void>()
  const onExit = vi.fn()
  let editor: Editor | null = null
  const onEditorChange = vi.fn((next: Editor | null) => {
    editor = next
  })
  const view = render(
    <ActiveTextEditor
      elementId="e_aaaaaaa1"
      initialDoc={initial}
      onChange={onChange}
      onExit={onExit}
      onEditorChange={onEditorChange}
    />,
  )
  return { ...view, onChange, onExit, onEditorChange, getEditor: () => editor }
}

describe('ActiveTextEditor single live instance [T4.4, FR-CVS-04, FR-TXT-08]', () => {
  it('mounts one focused ProseMirror view with the initial document', () => {
    const { container } = setup()
    const surface = screen.getByTestId('canvas-editor-e_aaaaaaa1')
    expect(container.querySelectorAll('.ProseMirror')).toHaveLength(1)
    expect(surface).toHaveTextContent('Hello')
    expect(document.activeElement).toBe(surface)
    expect(container.querySelector('.knovites-active-editor')).toHaveClass('nodrag', 'nowheel')
  })

  it('emits sanitized documents on change and drops disallowed attributes', () => {
    const { onChange, getEditor } = setup()
    act(() => {
      getEditor()!.chain().selectAll().setColor('#ff0000').run()
    })
    act(() => {
      getEditor()!.commands.insertContent(' world')
    })
    const last = onChange.mock.calls.at(-1)![0]
    expect(JSON.stringify(last)).toContain('world')
    expect(JSON.stringify(last)).not.toContain('#ff0000')
  })

  it('Escape exits; other keys never reach window-level canvas handlers', () => {
    const windowKeys = vi.fn()
    window.addEventListener('keydown', windowKeys)
    const { onExit } = setup()
    const surface = screen.getByTestId('canvas-editor-e_aaaaaaa1')
    fireEvent.keyDown(surface, { key: 'Delete' })
    fireEvent.keyDown(surface, { key: 'h' })
    expect(windowKeys).not.toHaveBeenCalled()
    fireEvent.keyDown(surface, { key: 'Escape' })
    expect(onExit).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', windowKeys)
  })

  it('reports the editor instance and clears it on unmount', () => {
    const { unmount, onEditorChange } = setup()
    expect(onEditorChange.mock.calls[0]![0]).not.toBeNull()
    unmount()
    expect(onEditorChange.mock.calls.at(-1)![0]).toBeNull()
  })
})

describe('caret safety while typing [FR-TXT-01, FR-CVS-07]', () => {
  function caretToEndNatively(surface: HTMLElement) {
    const text = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT).nextNode()!
    document.getSelection()!.collapse(text, text.textContent!.length)
  }

  it('Enter right after a native caret move acts at the new caret, not on the old selection', () => {
    const { getEditor } = setup(createPlainTextDoc('keep me'))
    const surface = screen.getByTestId('canvas-editor-e_aaaaaaa1')
    act(() => {
      getEditor()!.commands.selectAll()
    })
    act(() => {
      getEditor()!.commands.setTextSelection({ from: 1, to: 8 })
    })
    caretToEndNatively(surface) // the browser moved the caret; `selectionchange` is still pending
    act(() => {
      fireEvent.keyDown(surface, { key: 'Enter', keyCode: 13 })
    })
    expect(getEditor()!.getText()).toContain('keep me')
    expect(getEditor()!.state.doc.childCount).toBe(2)
  })

  it('a selection made just before focus moves to the toolbar still receives the format', () => {
    const { getEditor } = setup(createPlainTextDoc('format me'))
    const surface = screen.getByTestId('canvas-editor-e_aaaaaaa1')
    const text = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT).nextNode()!
    // Selected backwards like `Shift+Home`; `selectionchange` is still pending.
    document.getSelection()!.setBaseAndExtent(text, text.textContent!.length, text, 0)
    const control = document.body.appendChild(document.createElement('select'))
    act(() => control.focus())
    act(() => {
      getEditor()!.chain().focus().setFontSize('18px').run()
    })
    control.remove()
    expect(JSON.stringify(getEditor()!.getJSON())).toContain('"fontSize":"18px"')
  })

  it('re-rendering during a session does not push the editor options again', () => {
    const props = {
      elementId: 'e_aaaaaaa1',
      onExit: () => {},
      onEditorChange: vi.fn<(editor: Editor | null) => void>(),
    }
    const view = render(
      <ActiveTextEditor {...props} initialDoc={createPlainTextDoc('a')} onChange={() => {}} />,
    )
    const editor = props.onEditorChange.mock.calls[0]![0]!
    const setOptions = vi.spyOn(editor, 'setOptions')
    view.rerender(
      <ActiveTextEditor {...props} initialDoc={createPlainTextDoc('ab')} onChange={() => {}} />,
    )
    expect(setOptions).not.toHaveBeenCalled()
    expect(props.onEditorChange).toHaveBeenCalledTimes(1)
  })
})

describe('ActiveTextEditor link sanitization and Markdown input rules [T4.5, FR-TXT-02, FR-TXT-06]', () => {
  function typeText(editor: Editor, text: string) {
    // Drive ProseMirror's text input path so input rules fire, as real typing does.
    for (const char of text) {
      const { from, to } = editor.state.selection
      const handled = editor.view.someProp('handleTextInput', (f) =>
        f(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)),
      )
      if (!handled) editor.view.dispatch(editor.state.tr.insertText(char, from, to))
    }
  }

  function freshEditor() {
    const view = setup({ type: 'doc', content: [{ type: 'paragraph' }] })
    return { ...view, editor: view.getEditor()! }
  }

  it('drops javascript:/data: links from pasted HTML and refuses them in setLink', () => {
    const { editor, onChange } = freshEditor()
    act(() => {
      editor.commands.insertContent(
        '<p><a href="javascript:alert(1)">bad</a> <a href="data:text/html,x">data</a> <a href="https://ok.example">ok</a></p>',
      )
    })
    const saved = JSON.stringify(onChange.mock.calls.at(-1)![0])
    expect(saved).not.toContain('javascript:')
    expect(saved).not.toContain('data:text')
    expect(saved).toContain('https://ok.example')

    act(() => {
      editor.chain().selectAll().setLink({ href: 'javascript:alert(2)' }).run()
    })
    expect(JSON.stringify(editor.getJSON())).not.toContain('javascript:')
  })

  it.each([
    ['# ', 'heading'],
    ['- ', 'bulletList'],
    ['1. ', 'orderedList'],
    // TipTap 3.34 code-block rule: /^```([a-z]+)?[\s\n]$/ (needs a trailing space or Enter).
    ['``` ', 'codeBlock'],
  ])('"%s" turns the block into %s', (trigger, nodeType) => {
    const { editor } = freshEditor()
    act(() => {
      typeText(editor, trigger)
    })
    expect(editor.getJSON().content?.[0]?.type).toBe(nodeType)
  })

  it.each([
    ['**bold** ', 'bold'],
    ['*it* ', 'italic'],
    ['`code` ', 'code'],
  ])('"%s" applies the %s mark', (typed, mark) => {
    const { editor } = freshEditor()
    act(() => {
      typeText(editor, typed)
    })
    expect(JSON.stringify(editor.getJSON())).toContain(`"type":"${mark}"`)
  })

  it('"```python " opens a code block with that language', () => {
    const { editor } = freshEditor()
    act(() => {
      typeText(editor, '```python ')
    })
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: 'codeBlock',
      attrs: { language: 'python' },
    })
  })
})
