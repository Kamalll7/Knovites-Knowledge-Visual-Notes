import { expect, it } from 'vitest'
import { formatBytes } from '@/ui/lib/format-bytes'

it.each([
  [0, '0 B'],
  [999, '999 B'],
  [1000, '1.0 KB'],
  [1536, '1.5 KB'],
  [52_428_800, '50 MB'],
  [1023 * 1024, '1.0 MB'],
  [3.2 * 1024 ** 3, '3.2 GB'],
])('formats %d bytes as %s', (bytes, text) => {
  expect(formatBytes(bytes)).toBe(text)
})
