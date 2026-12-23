import { isPlainObject } from '@/domain/schema'

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    return [...keys].every((key) => deepEqual(a[key], b[key]))
  }
  return false
}

/** `null` when both sides changed the value differently. */
export function pickSide<T>(base: T, mine: T, theirs: T): 'mine' | 'theirs' | null {
  if (deepEqual(mine, base)) return 'theirs'
  if (deepEqual(theirs, base) || deepEqual(mine, theirs)) return 'mine'
  return null
}

export function latest(a: string, b: string): string {
  return Date.parse(b) > Date.parse(a) ? b : a
}
