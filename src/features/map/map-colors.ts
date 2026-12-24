import type { ComputeVisibleResult } from '@/domain/layout'
import type { NodeStatus } from '@/domain/schema'
import {
  BRANCH_HEXES,
  assignBranchIndexes,
  hashBranchIndex,
  paletteIndexOf,
} from '@/ui/lib/branch-color'

export type MapThemeMode = 'dark' | 'light'

/** WCAG 2.1 AA minimum normal-text contrast ratio (`docs/spec-ui-nfr.md` §7.4). */
export const WCAG_AA_TEXT_CONTRAST = 4.5

/**
 * Minimum HSL hue separation (degrees) between consecutive slots in the 8-branch cycle
 * (`src/ui/tokens.css` `--branch-1..8`, measured 26.7° light / 26.9° dark).
 */
export const MIN_ADJACENT_BRANCH_HUE_DEG = 25

/**
 * Minimum HSL hue separation (degrees) across all non-adjacent pairs in existing
 * `src/ui/tokens.css` `--branch-1..8` (measured 10.2° light b3/b7, 12.5° dark b2/b6).
 */
export const MIN_ALL_PAIRS_BRANCH_HUE_DEG = 10

/** Capsule tint strength mixed onto `--surface` (normal, focus path, active focus). */
export const CAPSULE_TINT_ALPHA = Object.freeze({
  base: 0.1,
  focusPath: 0.14,
  focus: 0.22,
} as const)

/** Per-depth lighten mix factor toward `--bg`/`#ffffff` for descendant accents (`FR-MAP-09`). */
export const DEPTH_LIGHTEN_STEP = 0.09
export const DEPTH_LIGHTEN_MAX = 0.36

/** Gentler light-theme depth lighten factor so all 8 branches x d=1..4 keep >= 3.0:1 edge contrast. */
export const LIGHT_DEPTH_LIGHTEN_STEP = 0.06
export const LIGHT_DEPTH_LIGHTEN_MAX = 0.2

export interface MapThemePalette {
  readonly bg: string
  readonly surface: string
  readonly surface2: string
  readonly border: string
  readonly fg: string
  readonly fgMuted: string
  readonly accent: string
  /** Text on `accent`. */
  readonly accentFg: string
  readonly danger: string
  readonly status: Readonly<Record<Exclude<NodeStatus, 'none'>, string>>
  readonly branches: readonly [string, string, string, string, string, string, string, string]
}

/** Exact hex values mirrored from `src/ui/tokens.css` (no hexes invented outside tokens). */
export const MAP_THEME_PALETTES: Readonly<Record<MapThemeMode, MapThemePalette>> = Object.freeze({
  light: Object.freeze({
    bg: '#e6eee9',
    surface: '#f7faf8',
    surface2: '#dae5de',
    border: '#bccbc2',
    fg: '#14211c',
    fgMuted: '#465950',
    accent: '#17352d',
    accentFg: '#f7faf8',
    danger: '#a8321f',
    status: Object.freeze({
      learning: '#8f4c00',
      practiced: '#1c57ad',
      mastered: '#0b6b4a',
    }),
    branches: BRANCH_HEXES.light,
  }),
  dark: Object.freeze({
    bg: '#12201c',
    surface: '#192b26',
    surface2: '#21372f',
    border: '#3a5449',
    fg: '#eef3ec',
    fgMuted: '#a6b8ae',
    accent: '#f2f0df',
    accentFg: '#12201c',
    danger: '#ff9c8c',
    status: Object.freeze({
      learning: '#ffbe5c',
      practiced: '#7cc4ff',
      mastered: '#74dfa2',
    }),
    branches: BRANCH_HEXES.dark,
  }),
})

export interface RgbColor {
  readonly r: number
  readonly g: number
  readonly b: number
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

export function hexToRgb(hex: string): RgbColor {
  const match = HEX_COLOR_RE.exec(hex)
  if (!match) throw new Error(`Invalid #rrggbb hex color: ${hex}`)
  const digits = match[1]!
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
  }
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

export function mixHex(foregroundHex: string, backgroundHex: string, weight: number): string {
  const t = Math.max(0, Math.min(1, weight))
  const fg = hexToRgb(foregroundHex)
  const bg = hexToRgb(backgroundHex)
  return rgbToHex({
    r: fg.r * t + bg.r * (1 - t),
    g: fg.g * t + bg.g * (1 - t),
    b: fg.b * t + bg.b * (1 - t),
  })
}

/** WCAG 2.1 relative luminance for an `#rrggbb` color. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const channel = (c: number): number => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG 2.1 contrast ratio between two `#rrggbb` colors (`1..21`). */
export function contrastRatio(hexA: string, hexB: string): number {
  const lA = relativeLuminance(hexA)
  const lB = relativeLuminance(hexB)
  return (Math.max(lA, lB) + 0.05) / (Math.min(lA, lB) + 0.05)
}

/** Returns HSL hue in `[0, 360)` for an `#rrggbb` color. */
export function hexToHueDeg(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const delta = max - min
  if (delta === 0) return 0
  const raw =
    max === rn
      ? ((gn - bn) / delta) % 6
      : max === gn
        ? (bn - rn) / delta + 2
        : (rn - gn) / delta + 4
  return (raw * 60 + 360) % 360
}

/** Shortest angular hue distance in degrees (`0..180`). */
export function hueDistanceDeg(hexA: string, hexB: string): number {
  const diff = Math.abs(hexToHueDeg(hexA) - hexToHueDeg(hexB))
  return Math.min(diff, 360 - diff)
}

/** A color picked from the palette of one theme is shown as the same hue of the other one. */
export function chosenColorHex(hex: string, theme: MapThemeMode): string {
  const index = paletteIndexOf(hex)
  return index === null ? hex : BRANCH_HEXES[theme][index]!
}

/** Text color for a solid fill: the theme's own dark or light one, else whichever can be read. */
export function inkOn(fillHex: string, theme: MapThemeMode): string {
  const { fg, bg, surface } = MAP_THEME_PALETTES[theme]
  const candidates = theme === 'dark' ? [bg, fg] : [surface, fg]
  return (
    candidates.find((hex) => contrastRatio(hex, fillHex) >= WCAG_AA_TEXT_CONTRAST) ??
    (contrastRatio('#000000', fillHex) >= WCAG_AA_TEXT_CONTRAST ? '#000000' : '#ffffff')
  )
}

/**
 * Lightens a branch accent progressively with tree depth (`FR-MAP-09`) while keeping
 * colors derived strictly from existing theme palette tokens.
 */
export function accentForDepth(baseAccentHex: string, depth: number, theme: MapThemeMode): string {
  const steps = Math.max(0, depth - 1)
  if (steps === 0) return baseAccentHex
  const step = theme === 'light' ? LIGHT_DEPTH_LIGHTEN_STEP : DEPTH_LIGHTEN_STEP
  const maxFactor = theme === 'light' ? LIGHT_DEPTH_LIGHTEN_MAX : DEPTH_LIGHTEN_MAX
  const factor = Math.min(maxFactor, steps * step)
  const lightenTarget =
    theme === 'dark' ? MAP_THEME_PALETTES.dark.fg : MAP_THEME_PALETTES.light.surface
  return mixHex(lightenTarget, baseAccentHex, factor)
}

export interface NodeColorStyles {
  readonly accentHex: string
  readonly fillHex: string
  readonly borderHex: string
  readonly textHex: string
  /** Smaller text beside the title. */
  readonly mutedHex: string
  readonly branchIndex: number | null
}

/**
 * Assigns deterministic branch hues to top-level branches (hash + adjacent sibling
 * collision avoidance), lightens descendants by depth, and honors `node.color` overrides.
 */
export function assignMapNodeColors(
  visible: ComputeVisibleResult,
  theme: MapThemeMode,
): ReadonlyMap<string, NodeColorStyles> {
  const palette = MAP_THEME_PALETTES[theme]
  const rootNode = visible.nodes[visible.rootId]
  const topLevelIds = rootNode ? [...rootNode.visibleChildIds] : []

  const branchIdxByTopId = assignBranchIndexes(topLevelIds)

  const styles = new Map<string, NodeColorStyles>()
  for (const id of visible.orderedIds) {
    const vNode = visible.nodes[id]
    if (!vNode) continue
    if (vNode.kind === 'root' || vNode.kind === 'overflow') {
      styles.set(id, {
        accentHex: palette.accent,
        fillHex: vNode.kind === 'root' ? palette.accent : palette.surface,
        borderHex: vNode.kind === 'root' ? palette.accent : palette.border,
        textHex: vNode.kind === 'root' ? palette.accentFg : palette.fg,
        mutedHex: palette.fgMuted,
        branchIndex: null,
      })
      continue
    }

    const branchRootId = vNode.branchRootId ?? (vNode.depth === 1 ? vNode.id : null)
    const branchIdx =
      branchRootId !== null
        ? (branchIdxByTopId.get(branchRootId) ?? hashBranchIndex(branchRootId))
        : 0
    const branchRootNode = branchRootId !== null ? visible.nodes[branchRootId] : undefined
    const inheritedBranchHex =
      branchRootNode && isHexColor(branchRootNode.color)
        ? chosenColorHex(branchRootNode.color, theme)
        : palette.branches[branchIdx]!
    const baseHex = isHexColor(vNode.color)
      ? chosenColorHex(vNode.color, theme)
      : inheritedBranchHex
    const accentHex = isHexColor(vNode.color)
      ? baseHex
      : accentForDepth(baseHex, vNode.depth, theme)
    // The main topics carry their color in full, so a branch can be found from afar.
    if (vNode.depth === 1) {
      const ink = inkOn(accentHex, theme)
      styles.set(id, {
        accentHex,
        fillHex: accentHex,
        borderHex: accentHex,
        textHex: ink,
        mutedHex: ink,
        branchIndex: isHexColor(vNode.color) ? null : branchIdx,
      })
      continue
    }
    const tintAlpha = vNode.isFocus
      ? CAPSULE_TINT_ALPHA.focus
      : vNode.isOnFocusPath
        ? CAPSULE_TINT_ALPHA.focusPath
        : CAPSULE_TINT_ALPHA.base
    const fillHex = mixHex(accentHex, palette.surface, tintAlpha)
    const borderHex =
      vNode.isFocus || vNode.isOnFocusPath
        ? accentHex
        : mixHex(accentHex, palette.bg, vNode.depth === 2 ? 0.6 : 0.34)

    styles.set(id, {
      accentHex,
      fillHex,
      borderHex,
      textHex: palette.fg,
      mutedHex: palette.fgMuted,
      branchIndex: isHexColor(vNode.color) ? null : branchIdx,
    })
  }

  return styles
}
