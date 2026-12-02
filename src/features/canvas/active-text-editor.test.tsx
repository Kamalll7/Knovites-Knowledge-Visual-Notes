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
