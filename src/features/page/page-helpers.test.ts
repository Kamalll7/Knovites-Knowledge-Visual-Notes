import { describe, expect, it } from 'vitest'
import { latestTimestamp } from '@/features/page/page-helpers'

describe('latestTimestamp [FR-PAGE-01]', () => {
  it('compares by time, not by text, and skips missing or invalid values', () => {
    expect(latestTimestamp([])).toBeNull()
    expect(latestTimestamp([undefined, null, 'junk'])).toBeNull()
    expect(
      latestTimestamp(['2026-12-22T08:00:00Z', '2026-12-22T08:00:00.500Z', undefined, 'zzz']),
    ).toBe('2026-12-22T08:00:00.500Z')
  })
})
