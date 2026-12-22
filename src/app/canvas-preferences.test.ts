import { describe, expect, it } from 'vitest'
import {
  CANVAS_GRID_STORAGE_KEY,
  readStoredCanvasGrid,
  writeStoredCanvasGrid,
} from '@/app/canvas-preferences'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

describe('canvas grid preference [FR-CVS-01]', () => {
  it('defaults to on for missing, invalid, or unreadable values', () => {
    expect(readStoredCanvasGrid(memoryStorage())).toBe(true)
    expect(readStoredCanvasGrid(memoryStorage({ [CANVAS_GRID_STORAGE_KEY]: 'junk' }))).toBe(true)
    expect(readStoredCanvasGrid(null)).toBe(true)
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(readStoredCanvasGrid(broken)).toBe(true)
    expect(() => writeStoredCanvasGrid(false, broken)).not.toThrow()
  })

  it('round-trips on and off', () => {
    const storage = memoryStorage()
    writeStoredCanvasGrid(false, storage)
    expect(readStoredCanvasGrid(storage)).toBe(false)
    writeStoredCanvasGrid(true, storage)
    expect(readStoredCanvasGrid(storage)).toBe(true)
  })
})
