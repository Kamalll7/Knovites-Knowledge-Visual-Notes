import { useMemo } from 'react'
import type { ReactNode } from 'react'
import type { ComputeVisibleResult, MapLayoutResult, TextMeasurerFn } from '@/domain/layout'
import { MapEdges } from '@/features/map/MapEdges'
import { MapNodePill } from '@/features/map/MapNodePill'
import { MAP_FIT_PADDING_PX, computeMapBoundingBox } from '@/features/map/map-bounds'
import {
  MAP_THEME_PALETTES,
  assignMapNodeColors,
  type MapThemeMode,
  type MapThemePalette,
} from '@/features/map/map-colors'
import { buildRenderedMapEdges, type MapEdgeOrientation } from '@/features/map/map-edge-path'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

export interface MapSvgViewProps {
  readonly layout: MapLayoutResult
  readonly visible: ComputeVisibleResult
  readonly orientation: MapEdgeOrientation
  readonly theme: MapThemeMode
  /** Optional explicit viewport size & scale for deterministic Tier 0/1/2 rendering. */
  readonly fixedViewport?: {
    readonly width: number
    readonly height: number
    readonly scale: number
  }
  /** Extra top padding in screen/world px to guarantee HUD elements never overlap nodes. */
  readonly hudTopReservePx?: number
  readonly measureText?: TextMeasurerFn
  readonly onSelectNode?: (nodeId: string) => void
  readonly onOpenNode?: (nodeId: string) => void
  readonly onCreateFirstNode?: () => void
  readonly welcome?: MapWelcome
}

/** What an empty map says and offers besides creating a node (`FR-ONB-01`). */
export interface MapWelcome {
  readonly message: string
  readonly actions: ReactNode
  readonly hideCreate?: boolean
}

/** Places on an empty map: main topics with a branch hue, and what could grow from them. */
const EMPTY_TOPICS = [
  {
    x: 128,
    y: -78,
    w: 96,
    hue: 0,
    twigs: [
      [236, -122, 74],
      [244, -60, 58],
    ],
  },
  { x: 118, y: 72, w: 78, hue: 2, twigs: [[222, 104, 84]] },
  {
    x: -126,
    y: 80,
    w: 104,
    hue: 1,
    twigs: [
      [-222, 126, 66],
      [-240, 66, 60],
    ],
  },
  { x: -120, y: -70, w: 84, hue: 4, twigs: [[-226, -104, 80]] },
] as const

function EmptyMapDrawing({ palette }: { readonly palette: MapThemePalette }) {
  return (
    <svg viewBox="-292 -152 584 304" aria-hidden="true" className="w-full max-w-[34rem]">
      {EMPTY_TOPICS.map(({ x, y, w, hue, twigs }) => {
        const color = palette.branches[hue]
        return (
          <g key={hue} fill="none" stroke={color} strokeLinecap="round">
            <path
              className="map-path-draw"
              pathLength={1}
              strokeWidth={6}
              d={`M 0 0 Q ${x * 0.5} ${y * 0.9} ${x} ${y}`}
            />
            {twigs.map(([tx, ty, tw]) => (
              <g key={tx}>
                <path
                  className="map-path-draw"
                  pathLength={1}
                  strokeWidth={2.5}
                  opacity={0.7}
                  d={`M ${x} ${y} Q ${(x + tx) / 2} ${y} ${tx} ${ty}`}
                />
                <rect
                  x={tx - tw / 2}
                  y={ty - 13}
                  width={tw}
                  height={26}
                  rx={8}
                  fill={palette.bg}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
              </g>
            ))}
            <rect
              x={x - w / 2}
              y={y - 17}
              width={w}
              height={34}
              rx={17}
              fill={color}
              stroke="none"
            />
          </g>
        )
      })}
      <circle r={44} fill={palette.accent} />
    </svg>
  )
}

/**
 * Pure static SVG tree map renderer (`T3.4b`, `FR-MAP-09`, `FR-MAP-12`).
 * Accepts any `MapLayoutResult` (radial or horizontal) and renders empty state when
 * only the virtual root exists. Contains strictly zero SVG `<filter>` elements.
 */
export function MapSvgView({
  layout,
  visible,
  orientation,
  theme,
  fixedViewport,
  hudTopReservePx = 0,
  measureText,
  onSelectNode,
  onOpenNode,
  onCreateFirstNode,
  welcome,
}: MapSvgViewProps) {
  const palette = MAP_THEME_PALETTES[theme]
  const nonRootCount = visible.orderedIds.filter((id) => visible.nodes[id]?.kind !== 'root').length

  const nodeColors = useMemo(() => assignMapNodeColors(visible, theme), [visible, theme])
  const renderedEdges = useMemo(
    () => buildRenderedMapEdges(layout, visible, orientation),
    [layout, visible, orientation],
  )
  const bbox = useMemo(() => computeMapBoundingBox(layout), [layout])

  if (nonRootCount === 0) {
    return (
      <section
        data-testid="map-empty-state"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-x-14 gap-y-6 px-6 py-10 lg:flex-row"
      >
        <EmptyMapDrawing palette={palette} />
        <div className="max-w-md text-center lg:text-left">
          <h1 className="text-4xl leading-tight font-bold text-balance text-foreground">
            {en.map.emptyTitle}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground">
            {welcome?.message ?? en.welcome.emptyBody}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 lg:justify-start">
            {welcome?.actions}
            {welcome?.hideCreate ? null : (
              <Button
                type="button"
                variant={welcome?.actions ? 'ghost' : 'default'}
                onClick={onCreateFirstNode}
                data-testid="create-first-node"
              >
                {en.map.createFirst}
              </Button>
            )}
          </div>
        </div>
      </section>
    )
  }

  let viewBox: string
  if (fixedViewport) {
    const worldW = fixedViewport.width / fixedViewport.scale
    const worldH = fixedViewport.height / fixedViewport.scale
    const centerX = (bbox.minX + bbox.maxX) / 2
    const topReserveWorld = hudTopReservePx / fixedViewport.scale
    const centerY = (bbox.minY + bbox.maxY) / 2 - topReserveWorld / 2
    viewBox = `${(centerX - worldW / 2).toFixed(2)} ${(centerY - worldH / 2).toFixed(2)} ${worldW.toFixed(2)} ${worldH.toFixed(2)}`
  } else {
    const padX = MAP_FIT_PADDING_PX
    const padTop = MAP_FIT_PADDING_PX + hudTopReservePx
    const padBottom = MAP_FIT_PADDING_PX
    viewBox = `${(bbox.minX - padX).toFixed(2)} ${(bbox.minY - padTop).toFixed(2)} ${(bbox.width + padX * 2).toFixed(2)} ${(bbox.height + padTop + padBottom).toFixed(2)}`
  }

  return (
    <div
      data-testid="map-svg-container"
      data-orientation={orientation}
      data-tier={layout.tier}
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
    >
      <h1 className="sr-only">{en.map.title}</h1>
      <svg
        role="img"
        aria-label={en.map.title}
        data-testid="map-svg"
        textRendering="geometricPrecision"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 block h-full w-full select-none"
        style={{ backgroundColor: palette.bg }}
      >
        <MapEdges edges={renderedEdges} nodeColors={nodeColors} fallbackStroke={palette.accent} />
        <g data-testid="map-nodes">
          {layout.orderedIds.map((id) => {
            const layoutNode = layout.nodes[id]
            const visibleNode = visible.nodes[id]
            const colors = nodeColors.get(id)
            if (!layoutNode || !visibleNode || !colors) return null
            return (
              <MapNodePill
                key={id}
                layoutNode={layoutNode}
                visibleNode={visibleNode}
                colors={colors}
                theme={theme}
                measureText={measureText}
                onSelect={onSelectNode}
                onOpen={onOpenNode}
              />
            )
          })}
        </g>
      </svg>
    </div>
  )
}
