import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import { createInertSyncStore, type SyncState, type SyncStoreApi } from '@/app/sync/sync-store'

export const SyncContext = createContext<SyncStoreApi>(createInertSyncStore())

export function useSync<U>(selector: (state: SyncState) => U): U {
  return useStore(useContext(SyncContext), selector)
}
