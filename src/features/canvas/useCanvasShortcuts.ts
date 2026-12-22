import { useEffect, useRef } from 'react'
import {
  CANVAS_CLIPBOARD_MIME,
  parseCanvasClipboard,
  type CanvasClipboardPayload,
} from '@/features/canvas/canvas-operations'
import type { WholeBoxMark } from '@/features/canvas/rich-text-ops'

export type CanvasTool = 'select' | 'hand' | 'text' | 'image'

export type CanvasShortcutAction =
  | { readonly type: 'delete' }
  | { readonly type: 'duplicate' }
  | { readonly type: 'escape' }
  | { readonly type: 'edit' }
  | { readonly type: 'format'; readonly mark: WholeBoxMark }
  | { readonly type: 'nudge'; readonly dx: number; readonly dy: number }
  | { readonly type: 'zorder'; readonly direction: 'forward' | 'backward' }
  | { readonly type: 'tool'; readonly tool: CanvasTool }
  | { readonly type: 'fit' }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }

export interface CanvasKeyLike {
  readonly key: string
  /** Physical key, for shortcuts whose `key` depends on the layout (`Shift+1`). */
  readonly code?: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

/** `true` when keyboard input belongs to a text field, an editor, or an open dialog/menu. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false
  const el = target as HTMLElement
  if (el.isContentEditable) return true
  return (
    el.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
    ) !== null
  )
}

/** `true` when `Enter` on the target already means something (a button, a link, a tab). */
export function isActivatableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false
  return (target as Element).closest('button, a[href], summary, [role="button"]') !== null
}

/** `true` when the user has a native (DOM) text selection, e.g. selecting text inside a card. */
export function hasNativeTextSelection(): boolean {
  if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return false
  const selection = window.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().length > 0)
}

/** Image files on a clipboard (by MIME; the import pipeline checks the real content). */
export function clipboardImageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter((file) => file.type.startsWith('image/'))
}

const NUDGE_STEP = 1
const NUDGE_STEP_SHIFT = 10

/**
 * Maps a key event to a canvas action (`FR-CVS-02`, `FR-CVS-03`). Copy/paste are handled through the
 * native `copy`/`paste` events instead so the system clipboard works across nodes.
 */
export function resolveCanvasShortcut(event: CanvasKeyLike): CanvasShortcutAction | null {
  const mod = event.ctrlKey || event.metaKey
  const key = event.key
  if (event.altKey) return null

  if (mod) {
    const lower = key.toLowerCase()
    if (event.shiftKey) {
      if (lower === 's') return { type: 'format', mark: 'strike' }
      return lower === 'z' ? { type: 'redo' } : null
    }
    if (lower === 'z') return { type: 'undo' }
    if (lower === 'd') return { type: 'duplicate' }
    if (lower === 'b') return { type: 'format', mark: 'bold' }
    if (lower === 'i') return { type: 'format', mark: 'italic' }
    if (lower === 'u') return { type: 'format', mark: 'underline' }
    return null
  }

  switch (key) {
    case 'Delete':
    case 'Backspace':
      return { type: 'delete' }
    case 'Escape':
      return { type: 'escape' }
    case 'Enter':
      return event.shiftKey ? null : { type: 'edit' }
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown': {
      const step = event.shiftKey ? NUDGE_STEP_SHIFT : NUDGE_STEP
      const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
      const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
      return { type: 'nudge', dx, dy }
    }
    case ']':
      return { type: 'zorder', direction: 'forward' }
    case '[':
      return { type: 'zorder', direction: 'backward' }
    default:
      break
  }

  if (event.shiftKey) return event.code === 'Digit1' ? { type: 'fit' } : null
  switch (key.toLowerCase()) {
    case 'h':
      return { type: 'tool', tool: 'hand' }
    case 't':
      return { type: 'tool', tool: 'text' }
    case 'i':
      return { type: 'tool', tool: 'image' }
    default:
      return null
  }
}

export interface CanvasShortcutHandlers {
  /** Returns `true` when the action was handled (default browser behavior is then prevented). */
  readonly onAction: (action: CanvasShortcutAction) => boolean
  /** Returns the clipboard text for the current selection, or `null` when nothing is selected. */
  readonly onCopy: () => string | null
  readonly onPasteElements: (payload: CanvasClipboardPayload) => void
  /** Image files pasted from the system clipboard (`FR-IMG-01`). */
  readonly onPasteFiles?: (files: File[]) => void
}

/**
 * Window-level canvas keyboard shortcuts and clipboard handling. Ignores events whose target is an
 * input, textarea, contenteditable editor, or dialog, and lets native copy through while the user
 * has a DOM text selection.
 */
export function useCanvasShortcuts(enabled: boolean, handlers: CanvasShortcutHandlers): void {
  const handlersRef = useRef(handlers)
  useEffect(() => {
    handlersRef.current = handlers
  })

  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if (isEditableTarget(event.target)) return
      const action = resolveCanvasShortcut(event)
      if (!action) return
      if (action.type === 'edit' && isActivatableTarget(event.target)) return
      if (handlersRef.current.onAction(action)) {
        event.preventDefault()
        // Keep React Flow's own arrow-key node movement from double-applying the nudge.
        event.stopPropagation()
      }
    }

    const handleCopy = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target) || hasNativeTextSelection()) return
      const text = handlersRef.current.onCopy()
      if (text === null || !event.clipboardData) return
      event.preventDefault()
      event.clipboardData.setData(CANVAS_CLIPBOARD_MIME, text)
      event.clipboardData.setData('text/plain', text)
    }

    const handlePaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target) || !event.clipboardData) return
      const raw =
        event.clipboardData.getData(CANVAS_CLIPBOARD_MIME) ||
        event.clipboardData.getData('text/plain')
      const payload = raw ? parseCanvasClipboard(raw) : null
      if (payload) {
        event.preventDefault()
        handlersRef.current.onPasteElements(payload)
        return
      }
      const files = clipboardImageFiles(event.clipboardData)
      if (files.length > 0 && handlersRef.current.onPasteFiles) {
        event.preventDefault()
        handlersRef.current.onPasteFiles(files)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('copy', handleCopy)
    document.addEventListener('paste', handlePaste)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('copy', handleCopy)
      document.removeEventListener('paste', handlePaste)
    }
  }, [enabled])
}
