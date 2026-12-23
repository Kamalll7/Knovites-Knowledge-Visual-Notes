import { useEffect, useState } from 'react'
import { readStorageUsage, type StorageUsage } from '@/storage'

/** Space used in this browser: `undefined` while asking, `null` when the browser does not say. */
export function useStorageUsage(): StorageUsage | null | undefined {
  const [usage, setUsage] = useState<StorageUsage | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    void readStorageUsage().then((result) => {
      if (!cancelled) setUsage(result)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return usage
}
