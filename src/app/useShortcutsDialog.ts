import { useCallback, useEffect, useRef, useState } from 'react'
import { TYPING_TARGETS } from '@/app/search/useSearchDialog'

/** Open state of the shortcuts dialog. `?` opens it everywhere except while typing (`FR-SET-03`). */
export function useShortcutsDialog(): {
  readonly open: boolean
  readonly show: () => void
  readonly close: () => void
  readonly returnFocus: () => void
} {
  const [open, setOpen] = useState(false)
  const returnToRef = useRef<HTMLElement | null>(null)

  const show = useCallback(() => {
    const element = document.activeElement
    returnToRef.current = element instanceof HTMLElement ? element : null
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  const returnFocus = useCallback(() => {
    const element = returnToRef.current
    // Opened from the command palette, the old element is gone.
    if (element?.isConnected && element !== document.body) element.focus()
    else document.getElementById('main-content')?.focus()
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.isComposing || event.repeat) return
      if (event.target instanceof Element && event.target.closest(TYPING_TARGETS)) return
      if (document.body.hasAttribute('data-scroll-locked')) return
      event.preventDefault()
      show()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [show])

  return { open, show, close, returnFocus }
}
