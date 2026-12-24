export interface StoragePersistNavigator {
  storage?: {
    persist?: () => Promise<boolean>
    persisted?: () => Promise<boolean>
    estimate?: () => Promise<{ usage?: number; quota?: number }>
  }
}

/**
 * Safely calls `navigator.storage.persist()` when supported (`FR-LOC-04`).
 * Never throws if the StorageManager API is absent, denied, or rejects.
 */
export async function requestPersistentStorage(
  nav: StoragePersistNavigator | undefined = typeof navigator !== 'undefined'
    ? navigator
    : undefined,
): Promise<boolean> {
  try {
    const storage = nav?.storage
    if (!storage || typeof storage.persist !== 'function') {
      return false
    }
    return await storage.persist()
  } catch {
    return false
  }
}

export interface StorageUsage {
  readonly usedBytes: number
  readonly quotaBytes: number | null
  /** The browser promised not to remove the data on its own when space runs low. */
  readonly persistent: boolean
}

/** Space used by this site as the browser reports it, or `null` when it does not say (`FR-SET-02`). */
export async function readStorageUsage(
  nav: StoragePersistNavigator | undefined = typeof navigator !== 'undefined'
    ? navigator
    : undefined,
): Promise<StorageUsage | null> {
  try {
    const estimate = await nav?.storage?.estimate?.()
    if (estimate?.usage === undefined) return null
    return {
      usedBytes: estimate.usage,
      quotaBytes: estimate.quota ?? null,
      persistent: (await nav?.storage?.persisted?.()) ?? false,
    }
  } catch {
    return null
  }
}
