/**
 * Curated canvas fonts (`FR-TXT-01`, `FR-TXT-04`). Values are stored verbatim in the TipTap
 * `textStyle.fontFamily` attribute, so they must stay stable once released. Multi-word family names
 * are quoted (a bare `Source Serif 4` would be an invalid CSS identifier).
 *
 * Inter is the default font (`FR-TXT-04`): choosing it removes the attribute instead of storing it.
 * Self-hosted `@fontsource-variable/*` files for the five non-default fonts need owner approval of
 * new dependencies (see `docs/open-questions.md`, 2026-12-02); until then the stacks fall back to
 * the platform fonts listed after the primary family.
 */
export interface CanvasFontOption {
  readonly id: string
  readonly label: string
  /** CSS `font-family` value, or `null` for the default (Inter, attribute removed). */
  readonly css: string | null
  /** Preview stack used by the picker (also for the default). */
  readonly preview: string
}

export const CANVAS_FONTS: ReadonlyArray<CanvasFontOption> = [
  {
    id: 'inter',
    label: 'Inter',
    css: null,
    preview: "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif",
  },
  {
    id: 'lora',
    label: 'Lora',
    css: "'Lora Variable', Lora, Georgia, serif",
    preview: "'Lora Variable', Lora, Georgia, serif",
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    css: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
    preview: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
  },
  {
    id: 'caveat',
    label: 'Caveat',
    css: "'Caveat Variable', Caveat, 'Comic Sans MS', cursive",
    preview: "'Caveat Variable', Caveat, 'Comic Sans MS', cursive",
  },
  {
    id: 'space-grotesk',
    label: 'Space Grotesk',
    css: "'Space Grotesk Variable', 'Space Grotesk', ui-sans-serif, sans-serif",
    preview: "'Space Grotesk Variable', 'Space Grotesk', ui-sans-serif, sans-serif",
  },
  {
    id: 'source-serif',
    label: 'Source Serif 4',
    css: "'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif",
    preview: "'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif",
  },
]

export const DEFAULT_FONT_SIZE_PX = 16
export const FONT_SIZE_PRESETS = [12, 14, 16, 20, 24, 32, 48, 72] as const
export const FONT_SIZE_MIN_PX = 8
export const FONT_SIZE_MAX_PX = 200

function firstFamily(value: string): string {
  return (value.split(',')[0] ?? '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\s+Variable$/i, '')
    .toLowerCase()
}

/**
 * Maps any pasted/parsed `font-family` to a curated stack, or `null` (default / unknown → dropped).
 */
export function normalizeCanvasFontFamily(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) return null
  const family = firstFamily(value)
  const match = CANVAS_FONTS.find((font) => font.label.toLowerCase() === family)
  return match?.css ?? null
}

export function findCanvasFont(css: string | null | undefined): CanvasFontOption {
  if (!css) return CANVAS_FONTS[0]!
  const family = firstFamily(css)
  return CANVAS_FONTS.find((font) => font.label.toLowerCase() === family) ?? CANVAS_FONTS[0]!
}

/** Accepts `NNpx` / `NN.NNpx` within bounds; `rem`/`em` are converted with a 16 px root. */
export function normalizeCanvasFontSize(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{1,3}(?:\.\d{1,2})?)(px|rem|em)$/.exec(value.trim())
  if (!match) return null
  const amount = Number(match[1])
  const px = match[2] === 'px' ? amount : amount * DEFAULT_FONT_SIZE_PX
  if (!Number.isFinite(px) || px < FONT_SIZE_MIN_PX || px > FONT_SIZE_MAX_PX) return null
  return `${Math.round(px)}px`
}

export function parseFontSizePx(value: string | null | undefined): number {
  if (!value) return DEFAULT_FONT_SIZE_PX
  const normalized = normalizeCanvasFontSize(value)
  return normalized ? Number(normalized.slice(0, -2)) : DEFAULT_FONT_SIZE_PX
}
