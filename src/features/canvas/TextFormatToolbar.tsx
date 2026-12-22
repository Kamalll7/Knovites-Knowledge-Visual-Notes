import { useInternalNode, useViewportStore } from '@xyflow/react'
import type { Editor } from '@tiptap/react'
import { useEditorState } from '@tiptap/react'
import {
  Baseline,
  Bold,
  Code,
  Highlighter,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  RemoveFormatting,
  SquareCode,
  Strikethrough,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Underline as UnderlineIcon,
} from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  HIGHLIGHT_COLOR_TOKENS,
  TEXT_COLOR_TOKENS,
  isAllowedHref,
  type HighlightColorToken,
  type TextColorToken,
} from '@/domain/schema'
import {
  CANVAS_FONTS,
  DEFAULT_FONT_SIZE_PX,
  FONT_SIZE_MAX_PX,
  FONT_SIZE_MIN_PX,
  FONT_SIZE_PRESETS,
  findCanvasFont,
  parseFontSizePx,
} from '@/features/canvas/canvas-fonts'
import { syncPendingDomSelection } from '@/features/canvas/sync-dom-selection'
import { CODE_BLOCK_LANGUAGES } from '@/features/canvas/code-languages'
import { computeToolbarPlacement } from '@/features/canvas/toolbar-placement'
import { en } from '@/i18n/en'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { cn } from '@/ui/lib/utils'

const TOOLBAR_HEIGHT_PX = 40

/** Keeps the editor focused/selection intact when a toolbar control is pressed. */
function keepEditorFocus(event: React.MouseEvent) {
  event.preventDefault()
}

/**
 * Popovers hand focus back to the editor, not to their trigger (Radix' default): otherwise the
 * caret silently leaves the note and whatever is typed next is lost. Focus that already moved to
 * another control (e.g. the font picker) stays there.
 */
function returnFocusToEditor(event: Event, editor: Editor) {
  event.preventDefault()
  const active = document.activeElement
  if (editor.isDestroyed || (active !== null && active !== document.body)) return
  editor.view.focus()
}

function ToolButton({
  label,
  active = false,
  onClick,
  testId,
  children,
}: {
  readonly label: string
  readonly active?: boolean
  readonly onClick: () => void
  readonly testId: string
  readonly children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      onMouseDown={keepEditorFocus}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-foreground/85 hover:bg-muted hover:text-foreground [&_svg]:size-3.5',
        active && 'bg-primary/15 text-primary hover:bg-primary/20',
      )}
    >
      {children}
    </button>
  )
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />
}

interface FormatState {
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  readonly code: boolean
  readonly bulletList: boolean
  readonly orderedList: boolean
  readonly blockquote: boolean
  readonly codeBlock: boolean
  readonly codeLanguage: string | null
  readonly link: boolean
  readonly linkHref: string
  readonly align: 'left' | 'center' | 'right'
  readonly block: 'paragraph' | 'h1' | 'h2' | 'h3'
  readonly fontFamily: string | null
  readonly fontSize: string | null
  readonly color: string | null
  readonly highlight: string | null
}

function readFormatState(editor: Editor): FormatState {
  const textStyle = editor.getAttributes('textStyle') as Record<string, unknown>
  const highlight = editor.getAttributes('highlight') as Record<string, unknown>
  const link = editor.getAttributes('link') as Record<string, unknown>
  const align = editor.isActive({ textAlign: 'center' })
    ? 'center'
    : editor.isActive({ textAlign: 'right' })
      ? 'right'
      : 'left'
  const block = editor.isActive('heading', { level: 1 })
    ? 'h1'
    : editor.isActive('heading', { level: 2 })
      ? 'h2'
      : editor.isActive('heading', { level: 3 })
        ? 'h3'
        : 'paragraph'
  const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null)
  return {
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    strike: editor.isActive('strike'),
    code: editor.isActive('code'),
    bulletList: editor.isActive('bulletList'),
    orderedList: editor.isActive('orderedList'),
    blockquote: editor.isActive('blockquote'),
    codeBlock: editor.isActive('codeBlock'),
    codeLanguage: str((editor.getAttributes('codeBlock') as Record<string, unknown>)['language']),
    link: editor.isActive('link'),
    linkHref: str(link['href']) ?? '',
    align,
    block,
    fontFamily: str(textStyle['fontFamily']),
    fontSize: str(textStyle['fontSize']),
    color: str(textStyle['color']),
    highlight: highlight['color'] === undefined ? null : str(highlight['color']),
  }
}

function TokenSwatch({
  cssVar,
  none = false,
}: {
  readonly cssVar?: string
  readonly none?: boolean
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative block size-4 rounded-[4px] border border-border',
        none && 'knovites-swatch-none',
      )}
      style={cssVar ? { backgroundColor: cssVar } : undefined}
    />
  )
}

function LinkEditor({
  editor,
  href,
  onDone,
}: {
  readonly editor: Editor
  readonly href: string
  readonly onDone: () => void
}) {
  const [value, setValue] = useState(href)
  const [error, setError] = useState(false)
  const apply = () => {
    const trimmed = value.trim()
    if (trimmed.length === 0) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      onDone()
      return
    }
    if (!isAllowedHref(trimmed)) {
      setError(true)
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run()
    onDone()
  }
  return (
    <form
      className="flex w-72 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}
    >
      <label className="text-xs font-medium text-muted-foreground" htmlFor="canvas-link-input">
        {en.canvas.format.linkLabel}
      </label>
      <input
        id="canvas-link-input"
        data-testid="canvas-link-input"
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          setError(false)
        }}
        placeholder="https://"
        className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {en.canvas.format.linkInvalid}
        </p>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => {
            editor.chain().focus().extendMarkRange('link').unsetLink().run()
            onDone()
          }}
          className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted"
        >
          {en.canvas.format.linkRemove}
        </button>
        <button
          type="submit"
          data-testid="canvas-link-apply"
          className="h-7 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/85"
        >
          {en.canvas.format.linkApply}
        </button>
      </div>
    </form>
  )
}

const SELECT_CLASS =
  'h-7 shrink-0 rounded-md border border-transparent bg-transparent px-1.5 text-xs text-foreground hover:bg-muted focus-visible:border-ring focus-visible:outline-none'

export interface TextFormatToolbarProps {
  readonly editor: Editor
  readonly textScale: number
}

/**
 * Formatting controls for the live editor (`FR-TXT-01`). Fixed screen size: rendered outside the
 * React Flow transform by `FloatingTextToolbar`.
 */
export const TextFormatToolbar = memo(function TextFormatToolbar({
  editor,
  textScale,
}: TextFormatToolbarProps) {
  const state = useEditorState({ editor, selector: ({ editor: e }) => readFormatState(e) })
  const [linkOpen, setLinkOpen] = useState(false)
  const chain = () => {
    // The buttons leave focus in the note, so a selection made just before is not known yet. Once
    // focus is elsewhere, the editor has read it on `blur` and the DOM selection may be stale.
    if (editor.view.hasFocus()) syncPendingDomSelection(editor.view)
    return editor.chain().focus()
  }
  const sizePx = parseFontSizePx(state.fontSize)
  const setSize = (px: number) => {
    const clamped = Math.min(FONT_SIZE_MAX_PX, Math.max(FONT_SIZE_MIN_PX, Math.round(px)))
    if (clamped === DEFAULT_FONT_SIZE_PX) chain().unsetFontSize().run()
    else chain().setFontSize(`${clamped}px`).run()
  }
  const font = findCanvasFont(state.fontFamily)
  const sizeOptions = [...new Set<number>([...FONT_SIZE_PRESETS, sizePx])].sort((a, b) => a - b)

  return (
    <div
      role="toolbar"
      aria-label={en.canvas.format.toolbarLabel}
      data-testid="canvas-format-toolbar"
      className="flex h-10 items-center gap-0.5 rounded-lg border border-border bg-card/95 px-1 shadow-lg backdrop-blur-sm"
    >
      <select
        aria-label={en.canvas.format.font}
        data-testid="canvas-format-font"
        value={font.id}
        onChange={(event) => {
          const next = CANVAS_FONTS.find((f) => f.id === event.target.value)
          if (!next || next.css === null) chain().unsetFontFamily().run()
          else chain().setFontFamily(next.css).run()
        }}
        className={cn(SELECT_CLASS, 'w-[118px]')}
        style={{ fontFamily: font.preview }}
      >
        {CANVAS_FONTS.map((f) => (
          <option key={f.id} value={f.id} style={{ fontFamily: f.preview }}>
            {f.label}
          </option>
        ))}
      </select>
      <Divider />
      <ToolButton
        label={en.canvas.format.smaller}
        testId="canvas-format-size-down"
        onClick={() => setSize(sizePx - 1)}
      >
        <Minus />
      </ToolButton>
      <select
        aria-label={en.canvas.format.size}
        data-testid="canvas-format-size"
        value={sizePx}
        onChange={(event) => setSize(Number(event.target.value))}
        className={cn(SELECT_CLASS, 'w-[52px] text-center tabular-nums')}
      >
        {sizeOptions.map((px) => (
          <option key={px} value={px}>
            {px}
          </option>
        ))}
      </select>
      <ToolButton
        label={en.canvas.format.larger}
        testId="canvas-format-size-up"
        onClick={() => setSize(sizePx + 1)}
      >
        <Plus />
      </ToolButton>
      {textScale !== 1 ? (
        <span
          data-testid="canvas-format-size-effective"
          title={en.canvas.format.effectiveSize}
          className="px-1 font-mono text-[11px] text-muted-foreground tabular-nums"
        >
          {`${sizePx}px ×${Number(textScale.toFixed(2))}`}
        </span>
      ) : null}
      <Divider />
      <select
        aria-label={en.canvas.format.blockType}
        data-testid="canvas-format-block"
        value={state.block}
        onChange={(event) => {
          const value = event.target.value
          if (value === 'paragraph') chain().setParagraph().run()
          else
            chain()
              .setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 })
              .run()
        }}
        className={cn(SELECT_CLASS, 'w-[86px]')}
      >
        <option value="paragraph">{en.canvas.format.paragraph}</option>
        <option value="h1">{en.canvas.format.heading(1)}</option>
        <option value="h2">{en.canvas.format.heading(2)}</option>
        <option value="h3">{en.canvas.format.heading(3)}</option>
      </select>
      <Divider />
      <ToolButton
        label={en.canvas.format.bold}
        testId="canvas-format-bold"
        active={state.bold}
        onClick={() => chain().toggleBold().run()}
      >
        <Bold />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.italic}
        testId="canvas-format-italic"
        active={state.italic}
        onClick={() => chain().toggleItalic().run()}
      >
        <Italic />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.underline}
        testId="canvas-format-underline"
        active={state.underline}
        onClick={() => chain().toggleUnderline().run()}
      >
        <UnderlineIcon />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.strike}
        testId="canvas-format-strike"
        active={state.strike}
        onClick={() => chain().toggleStrike().run()}
      >
        <Strikethrough />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.inlineCode}
        testId="canvas-format-code"
        active={state.code}
        onClick={() => chain().toggleCode().run()}
      >
        <Code />
      </ToolButton>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={en.canvas.format.textColor}
            aria-label={en.canvas.format.textColor}
            data-testid="canvas-format-color"
            onMouseDown={keepEditorFocus}
            className="inline-flex size-7 shrink-0 flex-col items-center justify-center rounded-md hover:bg-muted [&_svg]:size-3.5"
          >
            <Baseline />
            <span
              aria-hidden="true"
              className="mt-px h-0.5 w-3.5 rounded-full"
              style={{
                backgroundColor: state.color ? `var(--canvas-text-${state.color})` : 'var(--fg)',
              }}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          className="w-auto p-2"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => returnFocusToEditor(e, editor)}
        >
          <div role="group" aria-label={en.canvas.format.textColor} className="flex gap-1">
            <PopoverClose asChild>
              <button
                type="button"
                data-testid="canvas-format-color-auto"
                title={en.canvas.selection.tokens.auto}
                aria-pressed={state.color === null}
                onMouseDown={keepEditorFocus}
                onClick={() => chain().unsetColor().run()}
                className="rounded-md p-1 hover:bg-muted"
              >
                <TokenSwatch cssVar="var(--fg)" />
              </button>
            </PopoverClose>
            {TEXT_COLOR_TOKENS.map((token: TextColorToken) => (
              <PopoverClose key={token} asChild>
                <button
                  type="button"
                  data-testid={`canvas-format-color-${token}`}
                  title={en.canvas.selection.tokens[token]}
                  aria-pressed={state.color === token}
                  onMouseDown={keepEditorFocus}
                  onClick={() => chain().setColor(token).run()}
                  className={cn(
                    'rounded-md p-1 hover:bg-muted',
                    state.color === token && 'ring-1 ring-primary',
                  )}
                >
                  <TokenSwatch cssVar={`var(--canvas-text-${token})`} />
                </button>
              </PopoverClose>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={en.canvas.format.highlight}
            aria-label={en.canvas.format.highlight}
            data-testid="canvas-format-highlight"
            onMouseDown={keepEditorFocus}
            className={cn(
              'inline-flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-muted [&_svg]:size-3.5',
              state.highlight && 'bg-primary/15 text-primary',
            )}
          >
            <Highlighter />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          className="w-auto p-2"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => returnFocusToEditor(e, editor)}
        >
          <div role="group" aria-label={en.canvas.format.highlight} className="flex gap-1">
            <PopoverClose asChild>
              <button
                type="button"
                data-testid="canvas-format-highlight-none"
                title={en.canvas.selection.tokens.none}
                onMouseDown={keepEditorFocus}
                onClick={() => chain().unsetHighlight().run()}
                className="rounded-md p-1 hover:bg-muted"
              >
                <TokenSwatch none />
              </button>
            </PopoverClose>
            {HIGHLIGHT_COLOR_TOKENS.map((token: HighlightColorToken) => (
              <PopoverClose key={token} asChild>
                <button
                  type="button"
                  data-testid={`canvas-format-highlight-${token}`}
                  title={en.canvas.selection.tokens[token]}
                  aria-pressed={state.highlight === token}
                  onMouseDown={keepEditorFocus}
                  onClick={() => chain().setHighlight({ color: token }).run()}
                  className={cn(
                    'rounded-md p-1 hover:bg-muted',
                    state.highlight === token && 'ring-1 ring-primary',
                  )}
                >
                  <TokenSwatch cssVar={`var(--canvas-hl-${token}-bg)`} />
                </button>
              </PopoverClose>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <Divider />
      <ToolButton
        label={en.canvas.format.alignLeft}
        testId="canvas-format-align-left"
        active={state.align === 'left'}
        onClick={() => chain().unsetTextAlign().run()}
      >
        <TextAlignStart />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.alignCenter}
        testId="canvas-format-align-center"
        active={state.align === 'center'}
        onClick={() => chain().setTextAlign('center').run()}
      >
        <TextAlignCenter />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.alignRight}
        testId="canvas-format-align-right"
        active={state.align === 'right'}
        onClick={() => chain().setTextAlign('right').run()}
      >
        <TextAlignEnd />
      </ToolButton>
      <Divider />
      <ToolButton
        label={en.canvas.format.bulletList}
        testId="canvas-format-bullet"
        active={state.bulletList}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.orderedList}
        testId="canvas-format-ordered"
        active={state.orderedList}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.blockquote}
        testId="canvas-format-quote"
        active={state.blockquote}
        onClick={() => chain().toggleBlockquote().run()}
      >
        <Quote />
      </ToolButton>
      <ToolButton
        label={en.canvas.format.codeBlock}
        testId="canvas-format-codeblock"
        active={state.codeBlock}
        onClick={() => chain().toggleCodeBlock().run()}
      >
        <SquareCode />
      </ToolButton>
      {state.codeBlock ? (
        <select
          aria-label={en.canvas.code.language}
          data-testid="canvas-format-code-language"
          value={state.codeLanguage ?? 'plaintext'}
          onChange={(event) =>
            chain().updateAttributes('codeBlock', { language: event.target.value }).run()
          }
          className={cn(SELECT_CLASS, 'w-[104px]')}
        >
          {CODE_BLOCK_LANGUAGES.map((language) => (
            <option key={language.id} value={language.id}>
              {language.label}
            </option>
          ))}
          {state.codeLanguage &&
          !CODE_BLOCK_LANGUAGES.some((language) => language.id === state.codeLanguage) ? (
            <option value={state.codeLanguage}>{state.codeLanguage}</option>
          ) : null}
        </select>
      ) : null}
      <Popover open={linkOpen} onOpenChange={setLinkOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={en.canvas.format.link}
            aria-label={en.canvas.format.link}
            data-testid="canvas-format-link"
            onMouseDown={keepEditorFocus}
            className={cn(
              'inline-flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-muted [&_svg]:size-3.5',
              state.link && 'bg-primary/15 text-primary',
            )}
          >
            <LinkIcon />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          className="w-auto p-3"
          onCloseAutoFocus={(e) => returnFocusToEditor(e, editor)}
        >
          <LinkEditor
            key={state.linkHref}
            editor={editor}
            href={state.linkHref}
            onDone={() => setLinkOpen(false)}
          />
        </PopoverContent>
      </Popover>
      <ToolButton
        label={en.canvas.format.clear}
        testId="canvas-format-clear"
        onClick={() => chain().unsetAllMarks().clearNodes().run()}
      >
        <RemoveFormatting />
      </ToolButton>
    </div>
  )
})

export interface FloatingTextToolbarProps extends TextFormatToolbarProps {
  readonly elementId: string
  /** Flow-space position of the edited element (follows live drags). */
  readonly position: { readonly x: number; readonly y: number }
  readonly visualWidth: number
}

/**
 * Screen-space positioner (`FR-TXT-01`): only this leaf subscribes to the viewport transform, so
 * pan/zoom never re-renders the canvas nodes (S2 finding). Placed above the box, or below it when
 * there is no room above.
 */
export function FloatingTextToolbar({
  elementId,
  position,
  visualWidth,
  editor,
  textScale,
}: FloatingTextToolbarProps) {
  const transform = useViewportStore((s) => s.transform)
  const paneWidth = useViewportStore((s) => s.width)
  const paneHeight = useViewportStore((s) => s.height)
  const internal = useInternalNode(elementId)
  const anchorRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: TOOLBAR_HEIGHT_PX })

  useLayoutEffect(() => {
    const el = anchorRef.current
    if (!el) return
    const measure = () => {
      const width = el.offsetWidth
      const height = el.offsetHeight || TOOLBAR_HEIGHT_PX
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const [tx, ty, zoom] = transform
  const { left, top } = computeToolbarPlacement({
    boxLeft: position.x * zoom + tx,
    boxTop: position.y * zoom + ty,
    boxWidth: visualWidth * zoom,
    boxHeight: (internal?.measured.height ?? 0) * zoom,
    toolbarWidth: size.width,
    toolbarHeight: size.height,
    paneWidth,
    paneHeight,
  })

  return (
    <div
      ref={anchorRef}
      data-testid="canvas-format-toolbar-anchor"
      className="pointer-events-auto absolute top-0 left-0 z-30 max-w-[calc(100%-16px)] overflow-x-auto"
      style={{
        transform: `translate3d(${left}px, ${top}px, 0)`,
        visibility: size.width > 0 ? 'visible' : 'hidden',
      }}
    >
      <TextFormatToolbar editor={editor} textScale={textScale} />
    </div>
  )
}
