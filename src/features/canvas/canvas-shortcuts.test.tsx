import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  CANVAS_CLIPBOARD_MIME,
  serializeCanvasClipboard,
} from '@/features/canvas/canvas-operations'
import { createPlainTextDoc } from '@/features/canvas/canvas-model'
import {
  isEditableTarget,
  resolveCanvasShortcut,
  useCanvasShortcuts,
} from '@/features/canvas/useCanvasShortcuts'
import { CANVAS_SCHEMA_VERSION, type CanvasJson } from '@/domain/schema'

const key = (
  k: string,
  mods: Partial<Record<'ctrl' | 'meta' | 'shift' | 'alt', boolean>> = {},
) => ({
  key: k,
  ctrlKey: Boolean(mods.ctrl),
  metaKey: Boolean(mods.meta),
  shiftKey: Boolean(mods.shift),
  altKey: Boolean(mods.alt),
})

describe('resolveCanvasShortcut [T4.3, FR-CVS-02, FR-CVS-03]', () => {
  it('maps delete, duplicate, escape, nudge, z-order, and tools', () => {
    expect(resolveCanvasShortcut(key('Delete'))).toEqual({ type: 'delete' })
    expect(resolveCanvasShortcut(key('Backspace'))).toEqual({ type: 'delete' })
    expect(resolveCanvasShortcut(key('d', { ctrl: true }))).toEqual({ type: 'duplicate' })
    expect(resolveCanvasShortcut(key('D', { meta: true }))).toEqual({ type: 'duplicate' })
    expect(resolveCanvasShortcut(key('Escape'))).toEqual({ type: 'escape' })
    expect(resolveCanvasShortcut(key('ArrowLeft'))).toEqual({ type: 'nudge', dx: -1, dy: 0 })
    expect(resolveCanvasShortcut(key('ArrowDown', { shift: true }))).toEqual({
      type: 'nudge',
      dx: 0,
      dy: 10,
    })
    expect(resolveCanvasShortcut(key(']'))).toEqual({ type: 'zorder', direction: 'forward' })
    expect(resolveCanvasShortcut(key('['))).toEqual({ type: 'zorder', direction: 'backward' })
    expect(resolveCanvasShortcut(key('h'))).toEqual({ type: 'tool', tool: 'hand' })
    expect(resolveCanvasShortcut(key('t'))).toEqual({ type: 'tool', tool: 'text' })
    expect(resolveCanvasShortcut(key('i'))).toEqual({ type: 'tool', tool: 'image' })
  })

  it('maps Shift+1 to fit by physical key, whatever the layout types [FR-CVS-01]', () => {
    const shiftDigit = { ...key('!', { shift: true }), code: 'Digit1' }
    expect(resolveCanvasShortcut(shiftDigit)).toEqual({ type: 'fit' })
    expect(resolveCanvasShortcut({ ...shiftDigit, key: '1' })).toEqual({ type: 'fit' })
    expect(resolveCanvasShortcut({ ...key('1'), code: 'Digit1' })).toBeNull()
    expect(
      resolveCanvasShortcut({ ...key('!', { shift: true, ctrl: true }), code: 'Digit1' }),
    ).toBeNull()
  })

  it('maps Mod+B/I/U and Mod+Shift+S to whole-box formatting [T4.5, FR-TXT-05]', () => {
    expect(resolveCanvasShortcut(key('b', { ctrl: true }))).toEqual({
      type: 'format',
      mark: 'bold',
    })
    expect(resolveCanvasShortcut(key('I', { meta: true }))).toEqual({
      type: 'format',
      mark: 'italic',
    })
    expect(resolveCanvasShortcut(key('u', { ctrl: true }))).toEqual({
      type: 'format',
      mark: 'underline',
    })
    expect(resolveCanvasShortcut(key('S', { ctrl: true, shift: true }))).toEqual({
      type: 'format',
      mark: 'strike',
    })
    expect(resolveCanvasShortcut(key('s', { ctrl: true }))).toBeNull()
    expect(resolveCanvasShortcut(key('b', { ctrl: true, shift: true }))).toBeNull()
  })

  it('maps Mod+Z to undo and Mod+Shift+Z to redo [T4.7, FR-CVS-06]', () => {
    expect(resolveCanvasShortcut(key('z', { ctrl: true }))).toEqual({ type: 'undo' })
    expect(resolveCanvasShortcut(key('z', { meta: true }))).toEqual({ type: 'undo' })
    expect(resolveCanvasShortcut(key('Z', { ctrl: true, shift: true }))).toEqual({ type: 'redo' })
    expect(resolveCanvasShortcut(key('z', { meta: true, shift: true }))).toEqual({ type: 'redo' })
    expect(resolveCanvasShortcut(key('z'))).toBeNull()
    expect(resolveCanvasShortcut(key('z', { ctrl: true, alt: true }))).toBeNull()
  })

  it('maps Enter to edit mode, but not Shift/Ctrl+Enter [T4.4, FR-CVS-04]', () => {
    expect(resolveCanvasShortcut(key('Enter'))).toEqual({ type: 'edit' })
    expect(resolveCanvasShortcut(key('Enter', { shift: true }))).toBeNull()
    expect(resolveCanvasShortcut(key('Enter', { ctrl: true }))).toBeNull()
  })

  it('ignores browser shortcuts with modifiers', () => {
    expect(resolveCanvasShortcut(key('t', { ctrl: true }))).toBeNull()
    expect(resolveCanvasShortcut(key('c', { ctrl: true }))).toBeNull()
    expect(resolveCanvasShortcut(key('Delete', { alt: true }))).toBeNull()
  })

  it('detects editable targets', () => {
    const input = document.createElement('input')
    const div = document.createElement('div')
    div.setAttribute('contenteditable', 'true')
    const inner = document.createElement('span')
    div.appendChild(inner)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const button = document.createElement('button')
    dialog.appendChild(button)
    expect(isEditableTarget(input)).toBe(true)
    expect(isEditableTarget(inner)).toBe(true)
    expect(isEditableTarget(button)).toBe(true)
    expect(isEditableTarget(document.body)).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })
})

function clipboardEvent(type: 'copy' | 'paste', data: Record<string, string> = {}) {
  const store = new Map(Object.entries(data))
  const event = new Event(type, { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (t: string) => store.get(t) ?? '',
      setData: (t: string, v: string) => store.set(t, v),
      files: [],
    },
  })
  return { event, store }
}

describe('useCanvasShortcuts clipboard [T4.3, FR-CVS-03]', () => {
  const doc: CanvasJson = {
    schema: CANVAS_SCHEMA_VERSION,
    elements: {
      e_aaaaaaa1: {
        type: 'text',
        x: 1,
        y: 2,
        w: 320,
        z: 'a0',
        style: { bg: 'auto', border: 'auto' },
        content: createPlainTextDoc('hi'),
        updatedAt: '2026-12-02T10:00:00Z',
      },
    },
  }

  it('writes the canvas payload on copy and parses it back on paste', () => {
    const onPasteElements = vi.fn()
    const raw = serializeCanvasClipboard('__root__', doc, ['e_aaaaaaa1'])
    renderHook(() =>
      useCanvasShortcuts(true, {
        onAction: () => false,
        onCopy: () => raw,
        onPasteElements,
      }),
    )
    const copy = clipboardEvent('copy')
    document.body.dispatchEvent(copy.event)
    expect(copy.event.defaultPrevented).toBe(true)
    expect(copy.store.get(CANVAS_CLIPBOARD_MIME)).toBe(raw)

    const paste = clipboardEvent('paste', { 'text/plain': raw })
    document.body.dispatchEvent(paste.event)
    expect(onPasteElements).toHaveBeenCalledTimes(1)
    expect(Object.keys(onPasteElements.mock.calls[0]![0].elements)).toEqual(['e_aaaaaaa1'])
  })

  it('leaves paste into inputs and unrelated text untouched', () => {
    const onPasteElements = vi.fn()
    renderHook(() =>
      useCanvasShortcuts(true, { onAction: () => false, onCopy: () => null, onPasteElements }),
    )
    const input = document.createElement('input')
    document.body.appendChild(input)
    const raw = serializeCanvasClipboard('__root__', doc, ['e_aaaaaaa1'])
    const intoInput = clipboardEvent('paste', { 'text/plain': raw })
    input.dispatchEvent(intoInput.event)
    const plain = clipboardEvent('paste', { 'text/plain': 'just text' })
    document.body.dispatchEvent(plain.event)
    expect(onPasteElements).not.toHaveBeenCalled()
    expect(plain.event.defaultPrevented).toBe(false)
    input.remove()
  })
})

describe('Enter on focused controls [FR-CVS-04]', () => {
  it('leaves Enter to buttons and links, and still edits from the canvas', () => {
    const onAction = vi.fn(() => true)
    renderHook(() =>
      useCanvasShortcuts(true, { onAction, onCopy: () => null, onPasteElements: () => {} }),
    )
    const button = document.createElement('button')
    const link = document.createElement('a')
    link.href = '#/'
    const node = document.createElement('div')
    document.body.append(button, link, node)
    const press = (el: Element, k: string) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    press(button, 'Enter')
    press(link, 'Enter')
    expect(onAction).not.toHaveBeenCalled()
    press(node, 'Enter')
    expect(onAction).toHaveBeenCalledWith({ type: 'edit' })
    press(button, 'Delete')
    expect(onAction).toHaveBeenCalledWith({ type: 'delete' })
    button.remove()
    link.remove()
    node.remove()
  })
})
