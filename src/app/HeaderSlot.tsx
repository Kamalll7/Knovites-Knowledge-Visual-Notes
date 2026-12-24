import { useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { HeaderSlotContext } from '@/app/header-slot-context'

/** Shows where the person is, and the screen's own switches, in the one top bar (`§8.2`). */
export function HeaderSlot({ children }: { readonly children: ReactNode }) {
  const slot = useContext(HeaderSlotContext)
  if (slot === undefined) return children
  return slot === null ? null : createPortal(children, slot)
}
