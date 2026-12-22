import { useCallback, useState } from 'react'
import type { PreferenceStorageLike } from '@/app/map-preferences'

/** Per-device preference: dotted canvas background on/off (`FR-CVS-01`). Default: on. */
export const CANVAS_GRID_STORAGE_KEY = 'knovites.canvas.grid'

function getDefaultStorage(): PreferenceStorageLike | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Anything other than an explicit `'off'` (missing, unreadable, invalid) means "on". */
export function readStoredCanvasGrid(storage?: PreferenceStorageLike | null): boolean {
  const target = storage === undefined ? getDefaultStorage() : storage
  try {
    return target?.getItem(CANVAS_GRID_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function writeStoredCanvasGrid(
  visible: boolean,
  storage?: PreferenceStorageLike | null,
): void {
  const target = storage === undefined ? getDefaultStorage() : storage
  try {
    target?.setItem(CANVAS_GRID_STORAGE_KEY, visible ? 'on' : 'off')
  } catch {
    // Ignore storage errors (e.g. quota exceeded or private browsing)
  }
}

export function useCanvasGridPreference(): {
  readonly gridVisible: boolean
  readonly toggleGrid: () => void
} {
  const [gridVisible, setGridVisible] = useState(() => readStoredCanvasGrid())
  const toggleGrid = useCallback(() => {
    const next = !gridVisible
    writeStoredCanvasGrid(next)
    setGridVisible(next)
  }, [gridVisible])
  return { gridVisible, toggleGrid }
}
