import {
  Bold,
  BringToFront,
  Copy,
  Italic,
  SendToBack,
  SquareDashed,
  Square,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react'
import { memo } from 'react'
import {
  CANVAS_STYLE_TOKENS,
  type CanvasElement,
  type CanvasStyleToken,
  type CanvasTextElement,
} from '@/domain/schema'
import type { TextStylePatch } from '@/features/canvas/canvas-operations'
import { isMarkOnWholeDoc, type WholeBoxMark } from '@/features/canvas/rich-text-ops'
import {
  isFrameNoneStyle,
  resolveCanvasCardBgCss,
  resolveCanvasCardBorderCss,
} from '@/features/canvas/canvas-tokens'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { cn } from '@/ui/lib/utils'

export interface CanvasSelectionToolbarProps {
  readonly selected: ReadonlyArray<{ readonly id: string; readonly element: CanvasElement }>
  readonly onStyle: (patch: TextStylePatch) => void
  /** Applies a mark to the whole content of the selected text boxes (`FR-TXT-05`). */
  readonly onToggleMark: (mark: WholeBoxMark) => void
  readonly onResetScale: () => void
  readonly onBringToFront: () => void
  readonly onSendToBack: () => void
  readonly onDuplicate: () => void
  readonly onDelete: () => void
}

function formatScale(scale: number): string {
  return `×${Number(scale.toFixed(2))}`
}

function Swatch({
  token,
  kind,
}: {
  readonly token: CanvasStyleToken
  readonly kind: 'bg' | 'border'
}) {
  const none = token === 'none'
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative block size-4 rounded-[5px] border-2',
        none && 'knovites-swatch-none border-dashed border-muted-foreground/60',
      )}
      style={
        none
          ? undefined
          : kind === 'bg'
            ? {
                backgroundColor: resolveCanvasCardBgCss(token),
                borderColor: resolveCanvasCardBorderCss(token),
              }
            : { borderColor: resolveCanvasCardBorderCss(token), backgroundColor: 'transparent' }
      }
    />
  )
}

function StylePicker({
  kind,
  value,
  onPick,
}: {
  readonly kind: 'bg' | 'border'
  readonly value: CanvasStyleToken | null
  readonly onPick: (token: CanvasStyleToken) => void
}) {
  const label = kind === 'bg' ? en.canvas.selection.fill : en.canvas.selection.border
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid={`canvas-style-${kind}-trigger`}
          aria-label={label}
          className="h-7 gap-1.5 px-2 text-xs"
        >
          <Swatch token={value ?? 'auto'} kind={kind} />
          <span>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-auto p-2">
        <div role="group" aria-label={label} className="grid grid-cols-4 gap-1">
          {CANVAS_STYLE_TOKENS.map((token) => (
            <button
              key={token}
              type="button"
              data-testid={`canvas-style-${kind}-${token}`}
              aria-pressed={value === token}
              title={en.canvas.selection.tokens[token]}
              onClick={() => onPick(token)}
              className={cn(
                'flex flex-col items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground',
                value === token && 'bg-muted text-foreground ring-1 ring-primary',
              )}
            >
              <Swatch token={token} kind={kind} />
              <span>{en.canvas.selection.tokens[token]}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function commonValue<T>(values: ReadonlyArray<T>): T | null {
  if (values.length === 0) return null
  const first = values[0]!
  return values.every((v) => v === first) ? first : null
}

/**
 * Floating toolbar for the current canvas selection (`T4.3`, `FR-CVS-03`, `FR-CVS-05`). Rendered
 * outside the React Flow transform so it keeps a constant screen size.
 */
export const CanvasSelectionToolbar = memo(function CanvasSelectionToolbar({
  selected,
  onStyle,
  onToggleMark,
  onResetScale,
  onBringToFront,
  onSendToBack,
  onDuplicate,
  onDelete,
}: CanvasSelectionToolbarProps) {
  if (selected.length === 0) return null
  const texts = selected
    .map((s) => s.element)
    .filter((el): el is CanvasTextElement => el.type === 'text')
  const bg = commonValue(texts.map((t) => t.style.bg))
  const border = commonValue(texts.map((t) => t.style.border))
  const allFrameless = texts.length > 0 && texts.every((t) => isFrameNoneStyle(t.style))
  const scaled = texts.find((t) => (t.textScale ?? 1) !== 1)
  const markButtons = [
    ['bold', Bold, en.canvas.format.bold],
    ['italic', Italic, en.canvas.format.italic],
    ['underline', Underline, en.canvas.format.underline],
    ['strike', Strikethrough, en.canvas.format.strikeShortcut],
  ] as const

  return (
    <div
      role="toolbar"
      aria-label={en.canvas.selection.toolbarLabel}
      data-testid="canvas-selection-toolbar"
      data-selected-count={selected.length}
      className="pointer-events-auto absolute top-3 left-1/2 z-20 flex w-max max-w-[calc(100%-15rem)] -translate-x-1/2 flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card/95 p-1 shadow-md backdrop-blur-sm"
    >
      <span className="px-2 text-xs font-medium text-muted-foreground tabular-nums">
        {en.canvas.selection.count(selected.length)}
      </span>
      {texts.length > 0 ? (
        <>
          <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
          <StylePicker kind="bg" value={bg} onPick={(token) => onStyle({ bg: token })} />
          <StylePicker
            kind="border"
            value={border}
            onPick={(token) => onStyle({ border: token })}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="canvas-style-frame-toggle"
            aria-pressed={allFrameless}
            onClick={() =>
              onStyle(
                allFrameless ? { bg: 'auto', border: 'auto' } : { bg: 'none', border: 'none' },
              )
            }
            className="h-7 gap-1.5 px-2 text-xs"
          >
            {allFrameless ? (
              <Square className="size-3.5" aria-hidden="true" />
            ) : (
              <SquareDashed className="size-3.5" aria-hidden="true" />
            )}
            <span>{allFrameless ? en.canvas.selection.showBox : en.canvas.selection.hideBox}</span>
          </Button>
          <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
          {markButtons.map(([mark, Icon, label]) => {
            const active = texts.every((t) => isMarkOnWholeDoc(t.content, mark))
            return (
              <Button
                key={mark}
                type="button"
                variant="ghost"
                size="icon-sm"
                data-testid={`canvas-box-${mark}`}
                aria-label={label}
                title={label}
                aria-pressed={active}
                onClick={() => onToggleMark(mark)}
                className={cn(active && 'bg-primary/15 text-primary hover:bg-primary/20')}
              >
                <Icon aria-hidden="true" />
              </Button>
            )
          })}
          {scaled ? (
            <span className="ml-0.5 inline-flex items-center gap-0.5 rounded-md bg-secondary pl-2 text-xs">
              <span data-testid="canvas-scale-badge" className="font-mono tabular-nums">
                {formatScale(scaled.textScale ?? 1)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="canvas-scale-reset"
                aria-label={en.canvas.selection.resetScale}
                title={en.canvas.selection.resetScale}
                onClick={onResetScale}
                className="h-6 px-1.5 font-mono text-xs"
              >
                1×
              </Button>
            </span>
          ) : null}
        </>
      ) : null}
      <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-testid="canvas-bring-to-front"
        aria-label={en.canvas.selection.bringToFront}
        title={`${en.canvas.selection.bringToFront} (])`}
        onClick={onBringToFront}
      >
        <BringToFront aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-testid="canvas-send-to-back"
        aria-label={en.canvas.selection.sendToBack}
        title={`${en.canvas.selection.sendToBack} ([)`}
        onClick={onSendToBack}
      >
        <SendToBack aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-testid="canvas-duplicate"
        aria-label={en.canvas.selection.duplicate}
        title={`${en.canvas.selection.duplicate} (Ctrl+D)`}
        onClick={onDuplicate}
      >
        <Copy aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-testid="canvas-delete"
        aria-label={en.canvas.selection.delete}
        title={`${en.canvas.selection.delete} (Del)`}
        onClick={onDelete}
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  )
})
