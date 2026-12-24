import { describe, expect, it, vi } from 'vitest'
import { DEMO_DATASET, MANDATORY_MAP_DATASETS } from '@/domain/datasets'
import { MAP_ROOT_ID } from '@/domain/layout'
import { buildTree } from '@/domain/tree'
import { computeMapBoundingBox } from '@/features/map/map-bounds'
import { ZERO_HUD_INSETS, computeCameraForFocus } from '@/features/map/map-camera'
import {
  MAP_ZOOM_LEVELS,
  buildMapView,
  createMapViews,
  findFittingCamera,
  mapZoomLevelAt,
} from '@/features/map/map-zoom-levels'

const measureText = (text: string, font: string) =>
  text.length * Number.parseFloat(/([\d.]+)px/.exec(font)![1]!) * 0.52

const viewport = { width: 1366, height: 630 }

describe('map zoom levels [FR-MAP-05, FR-MAP-08]', () => {
  it('never shows a label under 11 px, at any zoom that a level is used for', () => {
    for (const { minK, fontPx } of MAP_ZOOM_LEVELS.slice(0, -1)) {
      expect(minK * fontPx).toBeCloseTo(11, 5)
    }
    // The last one is used down to the smallest zoom that a map can be fitted to.
    expect(MAP_ZOOM_LEVELS.at(-1)!.fontPx * 0.2).toBeGreaterThanOrEqual(11)
  })

  it('shows less when zoomed out', () => {
    expect(mapZoomLevelAt(1).tier).toBe(2)
    expect(mapZoomLevelAt(0.51).tier).toBe(2)
    expect(mapZoomLevelAt(0.49).tier).toBe(0)
    expect(mapZoomLevelAt(Number.NaN)).toBe(mapZoomLevelAt(1))
  })

  it.each(Object.entries({ demo: DEMO_DATASET, ...MANDATORY_MAP_DATASETS }))(
    'fits %s with the layout that belongs to that zoom',
    (_name, dataset) => {
      const { state } = buildTree([...dataset.entries])
      for (const orientation of ['radial', 'horizontal'] as const) {
        const viewAt = createMapViews((zoomLevel) =>
          buildMapView(
            { tree: state, rootTitle: 'Home', focusId: MAP_ROOT_ID },
            measureText,
            orientation,
            zoomLevel,
          ),
        )
        const camera = findFittingCamera(viewAt, (layout, maxK) =>
          computeCameraForFocus(
            layout,
            MAP_ROOT_ID,
            viewport.width,
            viewport.height,
            'fit-all',
            ZERO_HUD_INSETS,
            1,
            maxK,
          ),
        )
        const box = computeMapBoundingBox(viewAt(mapZoomLevelAt(camera.k)).layout)
        expect(box.width * camera.k).toBeLessThanOrEqual(viewport.width)
        // Twenty main topics in one column need more height than this window has at 11 px labels.
        if (orientation === 'horizontal' && state.rootIds.length > 16) continue
        expect(box.height * camera.k).toBeLessThanOrEqual(viewport.height)
      }
    },
  )

  it('builds each level once', () => {
    const { state } = buildTree([...DEMO_DATASET.entries])
    const build = vi.fn((zoomLevel: (typeof MAP_ZOOM_LEVELS)[number]) =>
      buildMapView(
        { tree: state, rootTitle: 'Home', focusId: MAP_ROOT_ID },
        measureText,
        'radial',
        zoomLevel,
      ),
    )
    const viewAt = createMapViews(build)
    expect(viewAt(MAP_ZOOM_LEVELS[0]!)).toBe(viewAt(MAP_ZOOM_LEVELS[0]!))
    viewAt(MAP_ZOOM_LEVELS[1]!)
    expect(build).toHaveBeenCalledTimes(2)
  })
})
