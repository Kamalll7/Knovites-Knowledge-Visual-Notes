import type { PointerEvent as ReactPointerEvent, SVGProps } from 'react'
import {
  DEFAULT_RADIAL_LAYOUT_CONFIG,
  type MapLayoutNode,
  type TextMeasurerFn,
  type VisibleMapNode,
} from '@/domain/layout'
import type { NodeStatus } from '@/domain/schema'
import {
  MAP_THEME_PALETTES,
  type MapThemeMode,
  type NodeColorStyles,
} from '@/features/map/map-colors'
import { mapNodeUnit } from '@/features/map/map-node-unit'

/** Measures at the base label size; every node multiplies them by its own unit. */
const TOPIC_WEIGHT = 700
const CORNER_RADIUS_PX = 11
const HALO_WIDTH_PX = 9
const FOCUS_RING_GAP_PX = 5
const STATUS_DISC_RADIUS_PX = 8.5
const STATUS_GLYPH_SIZE_PX = 10
/** Distance from the left edge to the center of the status disc, and to the title after it. */
const STATUS_CENTER_X_PX = 13.5
const STATUS_TITLE_X_PX = 26

export interface MapNodePillProps {
  readonly layoutNode: MapLayoutNode
  readonly visibleNode: VisibleMapNode
  readonly colors: NodeColorStyles
  readonly theme: MapThemeMode
  readonly measureText?: TextMeasurerFn
  readonly isHovered?: boolean
  readonly isKeyboardFocused?: boolean
  readonly isDraggable?: boolean
  readonly isDraggedSource?: boolean
  readonly dropState?: 'valid' | 'invalid' | null
  readonly onSelect?: (nodeId: string) => void
  readonly onOpen?: (nodeId: string) => void
  readonly onHoverStart?: (nodeId: string) => void
  readonly onHoverEnd?: (nodeId: string) => void
  readonly onNodePointerDown?: (nodeId: string, event: ReactPointerEvent<SVGGElement>) => void
  readonly groupRef?: (el: SVGGElement | null) => void
}

function StatusGlyph({
  status,
  color,
  discColor,
  cx,
  cy,
  unit,
}: {
  readonly status: Exclude<NodeStatus, 'none'>
  readonly color: string
  readonly discColor: string
  readonly cx: number
  readonly cy: number
  readonly unit: number
}) {
  const half = STATUS_GLYPH_SIZE_PX / 2

  return (
    <g
      data-testid={`node-status-${status}`}
      role="img"
      aria-label={status}
      transform={`translate(${cx - half * unit}, ${cy - half * unit})${unit === 1 ? '' : ` scale(${unit})`}`}
    >
      <circle
        cx={half}
        cy={half}
        r={STATUS_DISC_RADIUS_PX}
        fill={discColor}
        stroke={color}
        strokeOpacity={0.55}
        strokeWidth={1}
        data-testid="status-dot"
      />
      {status === 'mastered' ? (
        <path
          d="M 1.5 5.3 L 4.1 7.8 L 8.6 2.4"
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          data-testid="status-icon"
        />
      ) : status === 'practiced' ? (
        <path
          d="M 5 0.4 L 6.4 3.6 L 9.6 5 L 6.4 6.4 L 5 9.6 L 3.6 6.4 L 0.4 5 L 3.6 3.6 Z"
          fill={color}
          data-testid="status-icon"
        />
      ) : (
        <path
          d="M 1.2 2 C 3.2 2 4.5 2.6 5 3.6 C 5.5 2.6 6.8 2 8.8 2 L 8.8 7.8 C 6.8 7.8 5.5 8.3 5 9.1 C 4.5 8.3 3.2 7.8 1.2 7.8 Z"
          fill="none"
          stroke={color}
          strokeWidth={1.4}
          strokeLinejoin="round"
          data-testid="status-icon"
        />
      )}
    </g>
  )
}

/** The outline of a node, grown by `grow` on every side. */
function NodeOutline({
  node,
  corner,
  grow = 0,
  ...props
}: {
  readonly node: MapLayoutNode
  readonly corner: number
  readonly grow?: number
  readonly 'data-testid'?: string
} & SVGProps<SVGCircleElement> &
  SVGProps<SVGRectElement>) {
  if (node.shape === 'circle') {
    return <circle cx={0} cy={0} r={(node.radius ?? node.width / 2) + grow} {...props} />
  }
  return (
    <rect
      x={-node.width / 2 - grow}
      y={-node.height / 2 - grow}
      width={node.width + grow * 2}
      height={node.height + grow * 2}
      rx={corner + grow}
      {...props}
    />
  )
}

/**
 * One map node. Home is a light disc, the main topics are filled with their branch color, and
 * deeper nodes get quieter. A circle with its title outside is used when zoomed far out. Status is
 * a colored icon on a dark disc (`FR-MAP-09`), focus a ring and a halo, both without `<filter>`.
 */
export function MapNodePill({
  layoutNode,
  visibleNode,
  colors,
  theme,
  measureText,
  isHovered = false,
  isKeyboardFocused = false,
  isDraggable = false,
  isDraggedSource = false,
  dropState = null,
  onSelect,
  onOpen,
  onHoverStart,
  onHoverEnd,
  onNodePointerDown,
  groupRef,
}: MapNodePillProps) {
  const palette = MAP_THEME_PALETTES[theme]
  const unit = mapNodeUnit(layoutNode)
  const isOverflow = layoutNode.kind === 'overflow'
  const isRoot = layoutNode.kind === 'root'
  const isTopic = isRoot || (layoutNode.depth === 1 && !isOverflow)
  const isCircle = layoutNode.shape === 'circle'
  const status: NodeStatus = visibleNode.status
  const badgeSuffix =
    !isOverflow && !isRoot && visibleNode.hiddenCount > 0 ? ` · ${visibleNode.hiddenCount}` : ''
  const titleText = isOverflow ? visibleNode.title : layoutNode.displayTitle
  const { fonts } = DEFAULT_RADIAL_LAYOUT_CONFIG
  const badgeFontPx = fonts.badgePx * unit
  const corner = isTopic || isOverflow ? layoutNode.height / 2 : CORNER_RADIUS_PX * unit
  const label = layoutNode.labelBox
  const outside = isCircle && label !== null

  const widthOf = (text: string, px: number, weight: number) =>
    measureText ? measureText(text, `${weight} ${px}px ${fonts.family}`) : 0
  const contentWidth = (weight: number) =>
    widthOf(titleText, layoutNode.modelFontPx, weight) +
    (badgeSuffix ? widthOf(badgeSuffix, badgeFontPx, fonts.weight) : 0) +
    (status === 'none' ? 20 : STATUS_TITLE_X_PX + 10) * unit
  // The layout was measured with the normal weight; a long topic keeps it rather than spill out.
  const titleWeight =
    isTopic && (isCircle || contentWidth(TOPIC_WEIGHT) <= layoutNode.width)
      ? TOPIC_WEIGHT
      : fonts.weight

  // Title, status, and count stay together in the middle, also in a capsule wider than its text.
  let textX = 0
  let statusX = 0
  if (outside) {
    textX = label.x - layoutNode.x + label.width / 2
  } else if (!isCircle && status !== 'none') {
    const slack = measureText ? Math.max(0, (layoutNode.width - contentWidth(titleWeight)) / 2) : 0
    statusX = -layoutNode.width / 2 + slack + STATUS_CENTER_X_PX * unit
    textX = -layoutNode.width / 2 + slack + STATUS_TITLE_X_PX * unit
  }

  return (
    <g
      ref={groupRef}
      data-testid="map-node"
      data-node-id={layoutNode.id}
      data-node-kind={layoutNode.kind}
      data-node-shape={layoutNode.shape}
      data-truncated={layoutNode.isTruncated ? 'true' : 'false'}
      data-hovered={isHovered ? 'true' : 'false'}
      data-draggable={isDraggable ? 'true' : 'false'}
      data-drop-state={dropState ?? undefined}
      transform={`translate(${layoutNode.x}, ${layoutNode.y})`}
      opacity={isDraggedSource ? 0.42 : undefined}
      onClick={() => onSelect?.(layoutNode.id)}
      onDoubleClick={() => onOpen?.(layoutNode.id)}
      onPointerDown={(e) => onNodePointerDown?.(layoutNode.id, e)}
      onMouseEnter={() => onHoverStart?.(layoutNode.id)}
      onMouseLeave={() => onHoverEnd?.(layoutNode.id)}
      style={{ cursor: isDraggable ? 'grab' : onSelect || onOpen ? 'pointer' : 'default' }}
    >
      <g className="map-node-body" data-lifted={isHovered || undefined}>
        {dropState === 'valid' ? (
          <>
            <NodeOutline
              node={layoutNode}
              corner={corner}
              grow={8 * unit}
              fill="none"
              stroke={palette.status.mastered}
              strokeWidth={7 * unit}
              opacity={0.28}
            />
            <NodeOutline
              node={layoutNode}
              corner={corner}
              grow={4 * unit}
              fill="none"
              stroke={palette.status.mastered}
              strokeWidth={2.6 * unit}
              data-testid="map-node-drop-valid"
            />
          </>
        ) : dropState === 'invalid' ? (
          <NodeOutline
            node={layoutNode}
            corner={corner}
            grow={4 * unit}
            fill="none"
            stroke={palette.danger}
            strokeWidth={2.5 * unit}
            strokeDasharray={`${5 * unit} ${3 * unit}`}
            data-testid="map-node-drop-invalid"
          />
        ) : null}
        {visibleNode.isFocus ? (
          <>
            <NodeOutline
              node={layoutNode}
              corner={corner}
              grow={FOCUS_RING_GAP_PX * unit}
              fill="none"
              stroke={colors.accentHex}
              strokeWidth={HALO_WIDTH_PX * unit}
              opacity={0.24}
              data-testid="map-node-focus-halo"
            />
            <NodeOutline
              node={layoutNode}
              corner={corner}
              grow={FOCUS_RING_GAP_PX * unit}
              fill="none"
              stroke={palette.accent}
              strokeWidth={2 * unit}
            />
          </>
        ) : null}
        {isKeyboardFocused ? (
          <NodeOutline
            node={layoutNode}
            corner={corner}
            grow={(FOCUS_RING_GAP_PX + 4) * unit}
            fill="none"
            stroke={palette.accent}
            strokeWidth={2.5 * unit}
            strokeDasharray={`${6 * unit} ${3 * unit}`}
            data-testid="map-node-keyboard-ring"
          />
        ) : null}
        <NodeOutline
          node={layoutNode}
          corner={corner}
          fill={colors.fillHex}
          stroke={colors.borderHex}
          strokeWidth={(visibleNode.isOnFocusPath ? 2 : 1.5) * unit}
          strokeDasharray={isOverflow ? `${4 * unit} ${3 * unit}` : undefined}
          data-testid="map-node-shape"
        />
        {status !== 'none' ? (
          <StatusGlyph
            status={status}
            color={palette.status[status]}
            discColor={palette.bg}
            cx={statusX}
            cy={0}
            unit={unit}
          />
        ) : null}
        {layoutNode.labelVisible ? (
          <text
            x={textX}
            y={outside ? label.y - layoutNode.y + label.height * 0.72 : 0}
            textAnchor={!isCircle && status !== 'none' ? 'start' : 'middle'}
            dominantBaseline={outside ? 'auto' : 'central'}
            fill={isOverflow ? palette.fgMuted : outside ? palette.fg : colors.textHex}
            fontSize={layoutNode.modelFontPx}
            fontWeight={titleWeight}
            fontFamily={fonts.family}
            {...(outside
              ? {
                  paintOrder: 'stroke',
                  stroke: palette.bg,
                  strokeWidth: 5 * unit,
                  strokeLinejoin: 'round' as const,
                }
              : {})}
            data-testid="map-node-label"
          >
            {titleText}
            {badgeSuffix ? (
              <tspan
                fontSize={badgeFontPx}
                fontWeight={fonts.weight}
                fill={outside ? palette.fgMuted : colors.mutedHex}
              >
                {badgeSuffix}
              </tspan>
            ) : null}
          </text>
        ) : null}
      </g>
    </g>
  )
}
