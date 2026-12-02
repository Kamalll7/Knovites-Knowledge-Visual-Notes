const TOOLBAR_GAP_PX = 24
const PANE_MARGIN_PX = 8
/** Keeps clear of the canvas tools toolbar in the top-left corner. */
const MIN_TOP_PX = 56

export interface ToolbarPlacementInput {
  /** Edited box in pane (screen) pixels. */
  readonly boxLeft: number
  readonly boxTop: number
  readonly boxWidth: number
  readonly boxHeight: number
  readonly toolbarWidth: number
  readonly toolbarHeight: number
  readonly paneWidth: number
  readonly paneHeight: number
}

/**
 * Top-left of the floating toolbar: centered above the box, below it when there is no room above,
 * and always clamped inside the pane (`FR-TXT-01`).
 */
export function computeToolbarPlacement(input: ToolbarPlacementInput): {
  left: number
  top: number
} {
  const { boxLeft, boxTop, boxWidth, boxHeight, toolbarWidth, toolbarHeight } = input
  const centered = boxLeft + boxWidth / 2 - toolbarWidth / 2
  const maxLeft = Math.max(PANE_MARGIN_PX, input.paneWidth - toolbarWidth - PANE_MARGIN_PX)
  const left = Math.min(Math.max(centered, PANE_MARGIN_PX), maxLeft)
  const above = boxTop - toolbarHeight - TOOLBAR_GAP_PX
  let top = above >= MIN_TOP_PX ? above : boxTop + boxHeight + 12
  if (input.paneHeight > 0) {
    top = Math.min(top, Math.max(MIN_TOP_PX, input.paneHeight - toolbarHeight - PANE_MARGIN_PX))
  }
  return { left: Math.round(left), top: Math.round(top) }
}
