import { describe, expect, it } from 'vitest'
import { buildMapFocusState, readMapFocusState } from '@/app/map-focus'

describe('map focus hand-off [FR-PAGE-03]', () => {
  it('round-trips a node ID and ignores anything else', () => {
    expect(readMapFocusState(buildMapFocusState('01JC8ZQ4M7X2K9T5VB3N6D8RHW'))).toBe(
      '01JC8ZQ4M7X2K9T5VB3N6D8RHW',
    )
    for (const state of [null, undefined, 'x', 3, {}, { focusNodeId: 4 }, { focusNodeId: '' }]) {
      expect(readMapFocusState(state)).toBeNull()
    }
  })
})
