import { createContext, useContext } from 'react'

/** Opens the sync dialogs from anywhere; the app shell renders them. */
export interface SyncUi {
  readonly openConnect: () => void
  readonly openPanel: () => void
  readonly openConflicts: () => void
}

const NOOP = () => {}

export const SyncUiContext = createContext<SyncUi>({
  openConnect: NOOP,
  openPanel: NOOP,
  openConflicts: NOOP,
})

export function useSyncUi(): SyncUi {
  return useContext(SyncUiContext)
}
