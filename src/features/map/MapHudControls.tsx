import type { ReactNode } from 'react'
import { Focus, Maximize2, Minus, Plus } from 'lucide-react'
import type { MapOrientationPreference } from '@/app/map-preferences'
import type { ZoomTier } from '@/domain/layout'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { Segmented } from '@/ui/components/segmented'

export type MapViewMode = 'map' | 'outline'

const VIEW_MODES = [
  { value: 'map', label: en.map.viewMap, testId: 'map-view-mode-map' },
  { value: 'outline', label: en.map.viewOutline, testId: 'map-view-mode-outline' },
] as const

const ORIENTATIONS = [
  { value: 'radial', label: en.map.radial, testId: 'map-orientation-radial' },
  { value: 'horizontal', label: en.map.horizontal, testId: 'map-orientation-horizontal' },
] as const

export interface MapHudControlsProps {
  readonly leading?: ReactNode
  readonly viewMode?: MapViewMode
  readonly onViewModeChange?: (mode: MapViewMode) => void
  readonly orientation: MapOrientationPreference
  readonly onOrientationChange: (next: MapOrientationPreference) => void
}

/** Breadcrumb and view switches (`FR-MAP-04`, `11`, `14`). Outside the `<svg>`, so no overlap. */
export function MapHudControls({
  leading,
  viewMode = 'map',
  onViewModeChange,
  orientation,
  onOrientationChange,
}: MapHudControlsProps) {
  return (
    <div
      data-testid="map-hud-controls"
      className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2"
    >
      {leading}
      <div className="flex shrink-0 items-center gap-2">
        {viewMode === 'map' ? (
          <Segmented
            label={en.map.orientationLabel}
            value={orientation}
            options={ORIENTATIONS}
            onChange={onOrientationChange}
          />
        ) : null}
        {onViewModeChange ? (
          <Segmented
            label={en.map.viewModeLabel}
            value={viewMode}
            options={VIEW_MODES}
            onChange={onViewModeChange}
          />
        ) : null}
      </div>
    </div>
  )
}

export interface MapZoomControlsProps {
  readonly zoomScale: number
  readonly zoomTier: ZoomTier
  readonly onZoomIn: () => void
  readonly onZoomOut: () => void
  readonly onFitAll: () => void
  readonly onRecenterFocus: () => void
}

/** Zoom buttons under the map, on the right (`FR-MAP-06`, `§8.2`). */
export function MapZoomControls({
  zoomScale,
  zoomTier,
  onZoomIn,
  onZoomOut,
  onFitAll,
  onRecenterFocus,
}: MapZoomControlsProps) {
  return (
    <div
      role="group"
      aria-label={en.map.viewportLabel}
      className="ml-auto flex shrink-0 items-center gap-0.5"
    >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={en.map.zoomOut}
        data-testid="map-zoom-out"
        onClick={onZoomOut}
      >
        <Minus aria-hidden="true" />
      </Button>
      <span
        data-testid="map-zoom-chip"
        data-scale={zoomScale.toFixed(3)}
        data-tier={String(zoomTier)}
        className="w-11 text-center text-[13px] text-muted-foreground tabular-nums"
      >
        {Math.round(zoomScale * 100)}%
      </span>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={en.map.zoomIn}
        data-testid="map-zoom-in"
        onClick={onZoomIn}
      >
        <Plus aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={en.map.fitLabel}
        data-testid="map-fit"
        onClick={onFitAll}
      >
        <Maximize2 aria-hidden="true" />
        <span>{en.map.fit}</span>
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={en.map.focusLabel}
        data-testid="map-recenter"
        onClick={onRecenterFocus}
      >
        <Focus aria-hidden="true" />
        <span>{en.map.focus}</span>
      </Button>
    </div>
  )
}
