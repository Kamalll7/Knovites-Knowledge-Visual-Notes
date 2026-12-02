import { describe, expect, it } from 'vitest'
import { computeToolbarPlacement } from '@/features/canvas/toolbar-placement'

const BASE = {
  boxLeft: 400,
  boxTop: 300,
  boxWidth: 300,
  boxHeight: 120,
  toolbarWidth: 600,
  toolbarHeight: 40,
  paneWidth: 1000,
  paneHeight: 700,
}

describe('computeToolbarPlacement [T4.4, FR-TXT-01]', () => {
  it('centers the toolbar above the box', () => {
    expect(computeToolbarPlacement(BASE)).toEqual({ left: 250, top: 236 })
  })

  it('clamps horizontally inside the pane on both sides', () => {
    expect(computeToolbarPlacement({ ...BASE, boxLeft: 0 }).left).toBe(8)
    expect(computeToolbarPlacement({ ...BASE, boxLeft: 900 }).left).toBe(392)
    // Wider than the pane: pinned to the left margin (the anchor then scrolls horizontally).
    expect(computeToolbarPlacement({ ...BASE, toolbarWidth: 1200 }).left).toBe(8)
  })

  it('moves below the box when there is no room above, and stays inside the pane', () => {
    expect(computeToolbarPlacement({ ...BASE, boxTop: 80 }).top).toBe(212)
    expect(computeToolbarPlacement({ ...BASE, boxTop: 60, boxHeight: 900 }).top).toBe(652)
  })
})
