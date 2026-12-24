import {
  isCanvasStyleToken,
  isHighlightColorToken,
  isTextColorToken,
  type CanvasStyleToken,
  type CanvasTextStyle,
  type HighlightColorToken,
  type TextColorToken,
} from '@/domain/schema'

export type CodeColorToken = 'comment' | 'keyword' | 'string' | 'number' | 'title' | 'type' | 'meta'

export interface CanvasThemePalette {
  readonly canvasBg: string
  readonly defaultFg: string
  readonly text: Readonly<Record<TextColorToken, string>>
  readonly highlight: Readonly<
    Record<HighlightColorToken, { readonly bg: string; readonly fg: string }>
  >
  /** Syntax colors and the code block background (`--surface-2`) they sit on. */
  readonly codeBg: string
  readonly code: Readonly<Record<CodeColorToken, string>>
  readonly cardBg: Readonly<Record<Exclude<CanvasStyleToken, 'none'>, string>>
  readonly cardBorder: Readonly<Record<Exclude<CanvasStyleToken, 'none'>, string>>
}

/**
 * Canonical hex values mirroring `src/ui/tokens.css` for automated WCAG 2.1 AA contrast checks.
 */
export const CANVAS_TOKEN_PALETTE: Readonly<Record<'light' | 'dark', CanvasThemePalette>> = {
  light: {
    canvasBg: '#e6eee9',
    defaultFg: '#14211c',
    text: {
      accent: '#1d4e98',
      warning: '#7a4100',
      success: '#075a3d',
      danger: '#96291a',
      violet: '#5836ab',
    },
    highlight: {
      warning: { bg: '#fbe08a', fg: '#14211c' },
      success: { bg: '#aeebcd', fg: '#14211c' },
      accent: { bg: '#cfe2fb', fg: '#14211c' },
      danger: { bg: '#fbd0c6', fg: '#14211c' },
    },
    codeBg: '#dae5de',
    code: {
      comment: '#465950',
      keyword: '#5836ab',
      string: '#075a3d',
      number: '#7a4100',
      title: '#1d4e98',
      type: '#0a5563',
      meta: '#8f1f5a',
    },
    cardBg: {
      auto: '#f7faf8',
      accent: '#eaf2fd',
      warning: '#fdf5dc',
      success: '#e4f7ec',
      danger: '#fdeeea',
      violet: '#f2edfc',
    },
    cardBorder: {
      auto: '#bccbc2',
      accent: '#7da6de',
      warning: '#cf9f2b',
      success: '#5bb58d',
      danger: '#df8573',
      violet: '#a68fdc',
    },
  },
  dark: {
    canvasBg: '#12201c',
    defaultFg: '#eef3ec',
    text: {
      accent: '#9cc9ff',
      warning: '#ffc870',
      success: '#7fe3aa',
      danger: '#ffb0a2',
      violet: '#d0b9ff',
    },
    highlight: {
      warning: { bg: '#5a4210', fg: '#fdf0c8' },
      success: { bg: '#17513a', fg: '#d6f8e5' },
      accent: { bg: '#23456e', fg: '#dcebff' },
      danger: { bg: '#64291f', fg: '#ffe3dc' },
    },
    codeBg: '#21372f',
    code: {
      comment: '#a6b8ae',
      keyword: '#d0b9ff',
      string: '#7fe3aa',
      number: '#ffc870',
      title: '#9cc9ff',
      type: '#7fe0e6',
      meta: '#ffaed3',
    },
    cardBg: {
      auto: '#192b26',
      accent: '#1a2d3d',
      warning: '#312a17',
      success: '#173529',
      danger: '#35231f',
      violet: '#292740',
    },
    cardBorder: {
      auto: '#3a5449',
      accent: '#4f84bd',
      warning: '#a97a2a',
      success: '#3b8f68',
      danger: '#b9604f',
      violet: '#8468c2',
    },
  },
}

export function isFrameNoneStyle(style?: Partial<CanvasTextStyle> | null): boolean {
  return style?.bg === 'none' && style?.border === 'none'
}

export function resolveCanvasCardBgCss(token: CanvasStyleToken | unknown): string {
  if (token === 'none') return 'transparent'
  if (isCanvasStyleToken(token)) return `var(--canvas-card-bg-${token})`
  return 'var(--canvas-card-bg-auto)'
}

export function resolveCanvasCardBorderCss(token: CanvasStyleToken | unknown): string {
  if (token === 'none') return 'transparent'
  if (isCanvasStyleToken(token)) return `var(--canvas-card-border-${token})`
  return 'var(--canvas-card-border-auto)'
}

export function resolveTextColorCss(token: unknown): string | null {
  if (!isTextColorToken(token)) return null
  return `var(--canvas-text-${token})`
}

export function resolveHighlightToken(token: unknown): HighlightColorToken | null {
  return isHighlightColorToken(token) ? token : null
}
