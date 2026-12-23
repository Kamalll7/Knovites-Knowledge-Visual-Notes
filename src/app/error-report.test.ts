import { describe, expect, it } from 'vitest'
import { describeError } from '@/app/error-report'

function errorWith(stack: string, name = 'RangeError') {
  const error = new Error('secret note text')
  error.name = name
  error.stack = stack
  return error
}

describe('describeError [T7.3, FR-SET-04]', () => {
  it('names the type and the place, never the message', () => {
    const chrome = errorWith(
      'RangeError: secret note text\nmore secret\n    at fn (https://x.y/assets/index-Ab_1.js:12:34)\n    at https://x.y/src/app/App.tsx?t=1:5:6',
    )
    expect(describeError(chrome)).toBe('RangeError < index-Ab_1.js:12:34 < App.tsx:5:6')
    const firefox = errorWith('fn@https://x.y/assets/a.js:1:2\n@https://x.y/assets/b.js:3:4\n')
    expect(describeError(firefox)).toBe('RangeError < a.js:1:2 < b.js:3:4')
  })

  it('survives unusual values', () => {
    expect(describeError('secret note text')).toBe('Unknown error (string)')
    expect(describeError(errorWith('', 'secret note text'))).toBe('Error')
  })
})
