import {
  DEFAULT_HORIZONTAL_LAYOUT_CONFIG,
  DEFAULT_RADIAL_LAYOUT_CONFIG,
  compactRadialLayout,
  computeHorizontalLayout,
  computeRadialLayout,
  computeVisible,
  formatLayoutFont,
  type ComputeVisibleInput,
  type ComputeVisibleResult,
  type MapLayoutResult,
  type TextMeasurerFn,
  type ZoomTier,
} from '@/domain/layout'
import { MAP_FIT_MAX_K, type CameraTransform } from '@/features/map/map-camera'
import type { MapEdgeOrientation } from '@/features/map/map-edge-path'
import { MAP_BASE_FONT_PX, mapNodeUnit } from '@/features/map/map-node-unit'
import { MAP_CAPSULE_BOX_CONFIG } from '@/features/map/map-measure'

export interface MapZoomLevel {
  /** Smallest zoom of this level; the label is 11 px on screen there (`docs/plan.md` M3). */
  readonly minK: number
  /** What is shown (`FR-MAP-08`): 2 = capsules and grandchildren, 0 = circles of the main topics. */
  readonly tier: ZoomTier
  readonly fontPx: number
}

function level(tier: ZoomTier, fontPx: number, minK?: number): MapZoomLevel {
  return { tier, fontPx, minK: minK ?? DEFAULT_RADIAL_LAYOUT_CONFIG.minScreenFontPx / fontPx }
}

/**
 * Closest first. Zooming out makes labels larger on the map, so they never shrink below 11 px on
 * screen; from half size on, only the main topics stay.
 */
export const MAP_ZOOM_LEVELS: readonly MapZoomLevel[] = Object.freeze([
  level(2, MAP_BASE_FONT_PX),
  level(2, 22),
  level(0, 34),
  level(0, 55, 0),
])

export function mapZoomLevelAt(scale: number): MapZoomLevel {
  const k = Number.isFinite(scale) && scale > 0 ? scale : 1
  return MAP_ZOOM_LEVELS.find((entry) => k >= entry.minK) ?? MAP_ZOOM_LEVELS.at(-1)!
}

const CAPSULE_MIN_WIDTH_PX = 72
const ROOT_RADIUS_PX = 50
const ROOT_LABEL_PAD_PX = 10
const CIRCLE_MIN_RADIUS_PX = 14
const CIRCLE_MAX_RADIUS_PX = 34
const ROW_GAP_PX = 8
const ROW_CIRCLE_MIN_RADIUS_PX = 7
const ROW_CIRCLE_MAX_RADIUS_PX = 14
/** Lines grow slower than labels, or a zoomed-out map would be mostly lines. */
const LINK_PX = 44

/** Puts the title of Home inside its circle when there is room. */
function placeRootLabel(layout: MapLayoutResult, measureText: TextMeasurerFn): MapLayoutResult {
  const root = layout.nodes[layout.rootId]
  if (!root?.labelBox || root.radius === null) return layout
  const { fonts } = DEFAULT_RADIAL_LAYOUT_CONFIG
  const font = formatLayoutFont(root.modelFontPx, fonts, fonts.topicWeight)
  const pad = ROOT_LABEL_PAD_PX * mapNodeUnit(root)
  if (measureText(root.displayTitle, font) > (root.radius - pad) * 2) return layout
  return { ...layout, nodes: { ...layout.nodes, [root.id]: { ...root, labelBox: null } } }
}

/** Layout of the visible nodes for one zoom level. */
export function buildMapLayout(
  visible: ComputeVisibleResult,
  measureText: TextMeasurerFn,
  orientation: MapEdgeOrientation,
  { tier, fontPx }: MapZoomLevel,
): MapLayoutResult {
  const unit = fontPx / MAP_BASE_FONT_PX
  const box = {
    capsuleMinWidthPx: CAPSULE_MIN_WIDTH_PX * unit,
    capsuleMaxWidthPx: MAP_CAPSULE_BOX_CONFIG.capsuleMaxWidthPx * unit,
    capsulePaddingXPx: MAP_CAPSULE_BOX_CONFIG.capsulePaddingXPx * unit,
    capsuleMetaWidthPx: MAP_CAPSULE_BOX_CONFIG.capsuleMetaWidthPx * unit,
    capsuleTier1HeightPx: DEFAULT_RADIAL_LAYOUT_CONFIG.capsuleTier1HeightPx * unit,
    capsuleTier2HeightPx: DEFAULT_RADIAL_LAYOUT_CONFIG.capsuleTier1HeightPx * unit,
    rootRadiusPx: ROOT_RADIUS_PX * unit,
    tier0CircleMinRadiusPx: CIRCLE_MIN_RADIUS_PX * unit,
    tier0CircleMaxRadiusPx: CIRCLE_MAX_RADIUS_PX * unit,
    tier0LabelOffsetPx: 5 * unit,
    fonts: {
      ...MAP_CAPSULE_BOX_CONFIG.fonts,
      tier0LabelPx: fontPx,
      tier1Px: fontPx,
      tier2Px: fontPx,
    },
  }
  if (orientation === 'horizontal') {
    const layout = computeHorizontalLayout({
      visible,
      measureText,
      tier,
      config: {
        ...box,
        columnGapPx: DEFAULT_HORIZONTAL_LAYOUT_CONFIG.columnGapPx * Math.sqrt(unit),
        // Main topics stand in one column here, so the far levels keep their rows low.
        ...(tier === 0
          ? {
              minGapPx: ROW_GAP_PX * unit,
              tier0CircleMinRadiusPx: ROW_CIRCLE_MIN_RADIUS_PX * unit,
              tier0CircleMaxRadiusPx: ROW_CIRCLE_MAX_RADIUS_PX * unit,
              tier0LabelOffsetPx: 3 * unit,
            }
          : { minGapPx: DEFAULT_HORIZONTAL_LAYOUT_CONFIG.minGapPx * unit }),
      },
    })
    return placeRootLabel(layout, measureText)
  }
  const layout = computeRadialLayout({ visible, measureText, tier, config: box })
  return compactRadialLayout(placeRootLabel(layout, measureText), {
    gapPx: 14 * unit,
    linkPx: LINK_PX * Math.sqrt(unit),
    lineGapPx: 6 * unit,
  })
}

export interface MapView {
  readonly level: MapZoomLevel
  readonly visible: ComputeVisibleResult
  readonly layout: MapLayoutResult
}

export function buildMapView(
  input: Omit<ComputeVisibleInput, 'zoomTier'>,
  measureText: TextMeasurerFn,
  orientation: MapEdgeOrientation,
  zoomLevel: MapZoomLevel,
): MapView {
  const visible = computeVisible({ ...input, zoomTier: zoomLevel.tier })
  return {
    level: zoomLevel,
    visible,
    layout: buildMapLayout(visible, measureText, orientation, zoomLevel),
  }
}

/** The view of every zoom level for one state of the tree; each is built when first asked for. */
export function createMapViews(
  build: (zoomLevel: MapZoomLevel) => MapView,
): (zoomLevel: MapZoomLevel) => MapView {
  const built = new Map<MapZoomLevel, MapView>()
  return (zoomLevel) => {
    let view = built.get(zoomLevel)
    if (!view) {
      view = build(zoomLevel)
      built.set(zoomLevel, view)
    }
    return view
  }
}

/**
 * Finds the camera that shows the whole map. Each level has its own layout, so a zoom is only right
 * when it lies inside the level it was computed for; the closest such level shows the most.
 */
export function findFittingCamera(
  viewAt: (zoomLevel: MapZoomLevel) => MapView,
  cameraFor: (layout: MapLayoutResult, maxK: number) => CameraTransform,
): CameraTransform {
  let maxK = MAP_FIT_MAX_K
  let camera: CameraTransform | null = null
  for (const zoomLevel of MAP_ZOOM_LEVELS) {
    camera = cameraFor(viewAt(zoomLevel).layout, maxK)
    if (camera.k >= zoomLevel.minK) break
    // Just under this level, so rounding cannot select it again.
    maxK = zoomLevel.minK - 0.001
  }
  return camera!
}
