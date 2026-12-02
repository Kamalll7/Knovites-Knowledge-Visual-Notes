import { useKeyPress, type NodeProps, type ResizeParams } from '@xyflow/react'
import { GripHorizontal, Image as ImageIcon } from 'lucide-react'
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { CanvasImageElement, CanvasTextElement } from '@/domain/schema'
import { useCanvasAsset } from '@/features/canvas/canvas-assets'
import { useCanvasInteraction } from '@/features/canvas/canvas-interaction-context'
import {
  isTipTapDocEmpty,
  type CanvasImageFlowNode,
  type CanvasTextFlowNode,
} from '@/features/canvas/canvas-model'
import {
  isFrameNoneStyle,
  resolveCanvasCardBgCss,
  resolveCanvasCardBorderCss,
} from '@/features/canvas/canvas-tokens'
import { TEXT_RESIZE_POLICY, type TextResizeMode } from '@/features/canvas/canvas-operations'
import { ImageResizeHandles, TextResizeHandles } from '@/features/canvas/CanvasResizeHandles'
import { StaticTextContent } from '@/features/canvas/StaticTextContent'
import { en } from '@/i18n/en'

export interface CanvasTextSurfaceProps {
  readonly elementId: string
  readonly element: CanvasTextElement
  /** Live resize preview (logical width / scale) while a handle is dragged (`T4.3`). */
  readonly previewWidth?: number
  readonly previewScale?: number
  /**
   * `static` (default) renders the cached static content; `editing` renders `body` (the live editor)
   * with `canvas-editing-*` test ids; `placeholder` keeps the node's box measured but invisible while
   * the editor lives in the viewport portal.
   */
  readonly mode?: 'static' | 'editing' | 'placeholder'
  readonly body?: ReactNode
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function CanvasTextSurface({
  elementId,
  element,
  previewWidth,
  previewScale,
  mode = 'static',
  body,
}: CanvasTextSurfaceProps) {
  const prefix = mode === 'editing' ? 'canvas-editing' : 'canvas'
  const frameNone = isFrameNoneStyle(element.style)
  const isEmpty = useMemo(() => isTipTapDocEmpty(element.content), [element.content])
  const storedScale =
    element.textScale !== undefined && element.textScale > 0 ? element.textScale : 1
  const scale = previewScale ?? storedScale
  const logicalWidth = previewWidth ?? element.w
  const visualWidth = Math.round(logicalWidth * scale)
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)

  // `transform: scale()` does not affect layout, so the outer box (and the React Flow wrapper the
  // resize handles attach to) gets the scaled height explicitly. Only observed when scale !== 1.
  useLayoutEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return
    if (scale === 1) {
      outer.style.height = ''
      return
    }
    const sync = () => {
      outer.style.height = `${Math.round(inner.offsetHeight * scale)}px`
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [scale])

  const handleWheelCapture = (event: React.WheelEvent<HTMLDivElement>) => {
    const targetEl = event.target instanceof HTMLElement ? event.target : null
    const preEl = targetEl?.closest('pre')
    if (
      preEl instanceof HTMLElement &&
      preEl.scrollWidth > preEl.clientWidth + 1 &&
      (Math.abs(event.deltaX) > 0 || event.shiftKey)
    ) {
      event.stopPropagation()
    }
  }

  return (
    <div
      data-testid={`${prefix}-text-node-${elementId}`}
      data-element-type="text"
      data-text-scale={scale}
      ref={outerRef}
      className="relative"
      style={{
        width: `${visualWidth}px`,
        ...(mode === 'placeholder' ? { visibility: 'hidden' } : {}),
      }}
    >
      <div
        ref={innerRef}
        style={{
          width: `${logicalWidth}px`,
          ...(scale !== 1
            ? {
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }
            : {}),
        }}
      >
        <div
          data-testid={`${prefix}-card-surface-${elementId}`}
          data-frame-mode={frameNone ? 'none' : 'card'}
          data-bg-token={element.style.bg}
          data-border-token={element.style.border}
          data-empty={isEmpty && mode !== 'editing' ? 'true' : 'false'}
          data-editing={mode === 'editing' ? 'true' : undefined}
          onWheelCapture={handleWheelCapture}
          className={`knovites-canvas-card rounded-xl border p-3.5 ${frameNone ? '' : 'shadow-sm'}`}
          style={{
            backgroundColor: resolveCanvasCardBgCss(element.style.bg),
            borderColor: resolveCanvasCardBorderCss(element.style.border),
          }}
        >
          <div className="knovites-canvas-richtext">
            {mode === 'editing' ? (
              body
            ) : isEmpty ? (
              <p className="italic text-muted-foreground opacity-70">
                {en.canvas.emptyNotePlaceholder}
              </p>
            ) : (
              <StaticTextContent doc={element.content} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

interface TextResizePreview {
  readonly mode: TextResizeMode
  readonly width: number
}

export const CanvasTextNode = memo(function CanvasTextNode({
  data,
  selected,
}: NodeProps<CanvasTextFlowNode>) {
  const { readOnly, commitTextResize } = useCanvasInteraction()
  const [preview, setPreview] = useState<TextResizePreview | null>(null)
  const { element, elementId } = data
  const storedScale = element.textScale ?? 1

  const handlePreview = useCallback((mode: TextResizeMode, width: number) => {
    setPreview({ mode, width })
  }, [])
  const handleCommit = useCallback(
    (mode: TextResizeMode, params: ResizeParams) => {
      setPreview(null)
      commitTextResize(elementId, mode, params)
    },
    [commitTextResize, elementId],
  )

  const previewWidth =
    preview?.mode === 'reflow'
      ? clamp(preview.width / storedScale, TEXT_RESIZE_POLICY.minW, TEXT_RESIZE_POLICY.maxW)
      : undefined
  const previewScale =
    preview?.mode === 'scale'
      ? clamp(preview.width / element.w, TEXT_RESIZE_POLICY.minScale, TEXT_RESIZE_POLICY.maxScale)
      : undefined

  return (
    <>
      {!readOnly ? (
        <div
          data-testid={`canvas-drag-grip-${elementId}`}
          aria-hidden="true"
          className="knovites-drag-handle"
          data-visible={selected || data.isEditing ? 'true' : undefined}
        >
          <GripHorizontal className="size-3.5" />
        </div>
      ) : null}
      {selected && !readOnly && !data.isEditing ? (
        <TextResizeHandles
          nodeId={elementId}
          logicalWidth={element.w}
          onPreview={handlePreview}
          onCommit={handleCommit}
        />
      ) : null}
      <CanvasTextSurface
        elementId={elementId}
        element={element}
        previewWidth={previewWidth}
        previewScale={previewScale}
        mode={data.isEditing ? 'placeholder' : 'static'}
      />
    </>
  )
})

export interface CanvasImageSurfaceProps {
  readonly elementId: string
  readonly element: CanvasImageElement
}

export function CanvasImageSurface({ elementId, element }: CanvasImageSurfaceProps) {
  const { state, retry, markBroken } = useCanvasAsset(element.asset)
  const status = state.status === 'idle' ? 'loading' : state.status

  if (state.status === 'ready') {
    return (
      <div
        data-testid={`canvas-image-node-${elementId}`}
        data-element-type="image"
        data-asset-status="ready"
        className="knovites-canvas-image h-full w-full overflow-hidden rounded-lg"
      >
        <img
          src={state.url}
          alt={element.alt ?? ''}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={markBroken}
          className="pointer-events-none block h-full w-full object-fill select-none"
        />
      </div>
    )
  }

  const filename = element.asset.split('/').pop() ?? element.asset
  const failed = status === 'missing' || status === 'error'
  return (
    <div
      data-testid={`canvas-image-node-${elementId}`}
      data-element-type="image"
      data-asset-status={status}
      className="knovites-canvas-image flex h-full w-full flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/85 p-4 text-center shadow-sm"
    >
      <ImageIcon className="size-6 text-muted-foreground" aria-hidden="true" />
      <p className="mt-2 max-w-full truncate text-xs font-medium text-foreground">
        {failed ? en.canvas.image.missing : element.alt || en.canvas.image.loading}
      </p>
      <p className="mt-0.5 max-w-full truncate font-mono text-[11px] text-muted-foreground">
        {filename} · {element.nw} × {element.nh}
      </p>
      {failed ? (
        <button
          type="button"
          data-testid={`canvas-image-retry-${elementId}`}
          aria-label={en.canvas.image.retryLabel}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            retry()
          }}
          className="nodrag nopan mt-2 rounded-md border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          {en.canvas.image.retry}
        </button>
      ) : null}
    </div>
  )
}

export const CanvasImageNode = memo(function CanvasImageNode({
  data,
  selected,
}: NodeProps<CanvasImageFlowNode>) {
  const { readOnly, commitImageResize } = useCanvasInteraction()
  const shiftHeld = useKeyPress('Shift')
  const { elementId } = data
  const handleCommit = useCallback(
    (params: ResizeParams, lockAspectRatio: boolean) => {
      commitImageResize(elementId, params, lockAspectRatio)
    },
    [commitImageResize, elementId],
  )
  return (
    <>
      {selected && !readOnly ? (
        <ImageResizeHandles nodeId={elementId} shiftHeld={shiftHeld} onCommit={handleCommit} />
      ) : null}
      <CanvasImageSurface elementId={elementId} element={data.element} />
    </>
  )
})
