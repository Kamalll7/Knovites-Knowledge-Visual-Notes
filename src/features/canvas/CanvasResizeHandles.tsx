import {
  NodeResizeControl,
  ResizeControlVariant,
  type ControlPosition,
  type ResizeDragEvent,
  type ResizeParams,
  type ResizeParamsWithDirection,
} from '@xyflow/react'
import { memo } from 'react'
import {
  IMAGE_RESIZE_POLICY,
  TEXT_RESIZE_POLICY,
  type TextResizeMode,
} from '@/features/canvas/canvas-operations'

const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const
const SIDES = ['top', 'right', 'bottom', 'left'] as const

function stopWheel(event: React.WheelEvent) {
  event.stopPropagation()
}

/** Reads `Shift` from the pointer event that ended the gesture (`undefined` for touch). */
function sourceShiftKey(event: ResizeDragEvent): boolean | undefined {
  const source = event.sourceEvent as MouseEvent | TouchEvent | undefined
  return source && 'shiftKey' in source ? source.shiftKey : undefined
}

interface HandleProps {
  readonly nodeId: string
  readonly position: ControlPosition
  readonly kind: 'corner' | 'side'
  readonly keepAspectRatio: boolean
  readonly resizeDirection?: 'horizontal' | 'vertical'
  readonly minWidth: number
  readonly maxWidth: number
  readonly minHeight?: number
  readonly maxHeight?: number
  readonly onResize: (event: ResizeDragEvent, params: ResizeParamsWithDirection) => void
  readonly onResizeEnd: (event: ResizeDragEvent, params: ResizeParams) => void
}

function Handle({
  nodeId,
  position,
  kind,
  keepAspectRatio,
  resizeDirection,
  minWidth,
  maxWidth,
  minHeight,
  maxHeight,
  onResize,
  onResizeEnd,
}: HandleProps) {
  return (
    <NodeResizeControl
      nodeId={nodeId}
      position={position}
      variant={ResizeControlVariant.Handle}
      resizeDirection={resizeDirection}
      keepAspectRatio={keepAspectRatio}
      minWidth={minWidth}
      maxWidth={maxWidth}
      minHeight={minHeight}
      maxHeight={maxHeight}
      onResize={onResize}
      onResizeEnd={onResizeEnd}
      className={`knovites-resize-handle knovites-resize-${kind} nodrag nopan nowheel`}
    >
      <span
        data-testid={`canvas-resize-${nodeId}-${position}`}
        data-resize-kind={kind}
        aria-hidden="true"
        onWheelCapture={stopWheel}
        className="block h-full w-full"
      />
    </NodeResizeControl>
  )
}

export interface TextResizeHandlesProps {
  readonly nodeId: string
  readonly logicalWidth: number
  readonly onPreview: (mode: TextResizeMode, width: number) => void
  readonly onCommit: (mode: TextResizeMode, params: ResizeParams) => void
}

/**
 * Text gesture contract (owner decision 2026-11-27): left/right side handles reflow the width
 * (`w`), the four corners scale `textScale` proportionally. Top/bottom sides are not rendered
 * because the text height is always automatic.
 */
export const TextResizeHandles = memo(function TextResizeHandles({
  nodeId,
  logicalWidth,
  onPreview,
  onCommit,
}: TextResizeHandlesProps) {
  return (
    <>
      {(['left', 'right'] as const).map((position) => (
        <Handle
          key={position}
          nodeId={nodeId}
          position={position}
          kind="side"
          keepAspectRatio={false}
          resizeDirection="horizontal"
          minWidth={1}
          maxWidth={Number.MAX_SAFE_INTEGER}
          onResize={(_, params) => onPreview('reflow', params.width)}
          onResizeEnd={(_, params) => onCommit('reflow', params)}
        />
      ))}
      {CORNERS.map((position) => (
        <Handle
          key={position}
          nodeId={nodeId}
          position={position}
          kind="corner"
          keepAspectRatio={true}
          minWidth={Math.round(logicalWidth * TEXT_RESIZE_POLICY.minScale)}
          maxWidth={Math.round(logicalWidth * TEXT_RESIZE_POLICY.maxScale)}
          onResize={(_, params) => onPreview('scale', params.width)}
          onResizeEnd={(_, params) => onCommit('scale', params)}
        />
      ))}
    </>
  )
})

export interface ImageResizeHandlesProps {
  readonly nodeId: string
  /** `true` while `Shift` is held: frees the aspect ratio (owner decision 2026-11-27). */
  readonly shiftHeld: boolean
  readonly onCommit: (params: ResizeParams, lockAspectRatio: boolean) => void
}

export const ImageResizeHandles = memo(function ImageResizeHandles({
  nodeId,
  shiftHeld,
  onCommit,
}: ImageResizeHandlesProps) {
  const handleEnd = (event: ResizeDragEvent, params: ResizeParams) => {
    const shift = sourceShiftKey(event) ?? shiftHeld
    onCommit(params, !shift)
  }
  return (
    <>
      {[...CORNERS, ...SIDES].map((position) => (
        <Handle
          key={position}
          nodeId={nodeId}
          position={position}
          kind={(SIDES as readonly string[]).includes(position) ? 'side' : 'corner'}
          keepAspectRatio={!shiftHeld}
          minWidth={IMAGE_RESIZE_POLICY.minW}
          maxWidth={IMAGE_RESIZE_POLICY.maxW}
          minHeight={IMAGE_RESIZE_POLICY.minH}
          maxHeight={IMAGE_RESIZE_POLICY.maxH}
          onResize={() => {}}
          onResizeEnd={handleEnd}
        />
      ))}
    </>
  )
})
