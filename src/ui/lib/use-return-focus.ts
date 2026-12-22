import { useLayoutEffect, useRef } from 'react'

/**
 * Runs `returnFocus` in the same step that removes a dialog. Radix does it from a timer, and
 * browsers handle key presses before timers: the first letters typed after closing could get lost,
 * and the late focus could be taken from whatever opened next. Render the dialog only while `open`
 * (`open ? <Dialog open … /> : null`) and prevent Radix' own `onCloseAutoFocus`.
 */
export function useReturnFocus(open: boolean, returnFocus: () => void): void {
  const wasOpenRef = useRef(false)
  useLayoutEffect(() => {
    const closed = wasOpenRef.current && !open
    wasOpenRef.current = open
    if (closed) returnFocus()
  }, [open, returnFocus])
}
