import { DEFAULT_RADIAL_LAYOUT_CONFIG, type MapLayoutNode } from '@/domain/layout'

/** Label size every other map measure is designed for (px). */
export const MAP_BASE_FONT_PX = DEFAULT_RADIAL_LAYOUT_CONFIG.fonts.tier2Px

/** How much larger than the base design this node is drawn (`map-zoom-levels.ts`). */
export function mapNodeUnit(node: Pick<MapLayoutNode, 'modelFontPx'>): number {
  return Math.max(1, node.modelFontPx / MAP_BASE_FONT_PX)
}
