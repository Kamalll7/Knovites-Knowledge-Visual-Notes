import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

/** Places where a plain key is text, or belongs to a dialog. */
export const TYPING_TARGETS =
  'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="dialog"]'

/**
 * Open state of the command palette. `Ctrl/Cmd+K` anywhere opens or closes it, and `/` opens it on
 * the map (`FR-SRC-01`, `FR-MAP-07`). Another modal dialog keeps the keyboard to itself.
 */
export function useSearchDialog(): {
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  readonly returnFocus: () => void
} {
  const [open, setOpenState] = useState(false)
  const returnToRef = useRef<{ element: HTMLElement; range: Range | null } | null>(null)
  const onMap = useLocation().pathname === '/'

  const setOpen = useCallback((next: boolean) => {
    if (next) {
      const element = document.activeElement
      const selection = document.getSelection()
      returnToRef.current =
        element instanceof HTMLElement && element !== document.body
          ? {
              element,
              range:
                element.isContentEditable && selection && selection.rangeCount > 0
                  ? selection.getRangeAt(0).cloneRange()
                  : null,
            }
          : null
    }
    setOpenState(next)
  }, [])

  const returnFocus = useCallback(() => {
    const target = returnToRef.current
    returnToRef.current = null
    if (!target?.element.isConnected) return
    target.element.focus()
    // Focusing rich text alone puts the caret at its start.
    if (target.range) {
      const selection = document.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(target.range)
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey) return
      const mod = event.ctrlKey || event.metaKey
      const isModK = mod && !event.shiftKey && event.key.toLowerCase() === 'k'
      // `Shift` is allowed: on many keyboard layouts `/` needs it.
      const isSlash = onMap && event.key === '/' && !mod
      if (!isModK && !isSlash) return
      if (isSlash && event.target instanceof Element && event.target.closest(TYPING_TARGETS)) return
      event.preventDefault()
      // Radix marks the body while a modal is open; only the palette itself may be closed then.
      if (!open && document.body.hasAttribute('data-scroll-locked')) return
      setOpen(!open)
    }
    // Capture: the rich-text editor must not see the shortcut first.
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onMap, open, setOpen])

  return { open, setOpen, returnFocus }
}
