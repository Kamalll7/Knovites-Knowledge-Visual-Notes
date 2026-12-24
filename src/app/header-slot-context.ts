import { createContext } from 'react'

/** Place in the top bar for the screen on show; `undefined` outside the app shell. */
export const HeaderSlotContext = createContext<HTMLElement | null | undefined>(undefined)
