import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { NodeJson } from '@/domain/schema'
import { VIRTUAL_ROOT_ID, buildTree } from '@/domain/tree'
import {
  BRANCH_HEXES,
  assignBranchIndexes,
  branchColorOf,
  paletteIndexOf,
} from '@/ui/lib/branch-color'

function meta(id: string, order: string, color: string | null = null): NodeJson {
  return {
    schema: 1,
    id,
    title: id,
    type: 'concept',
    status: 'none',
    tags: [],
    order,
    color,
    links: [],
    createdAt: '2026-12-24T00:00:00Z',
    updatedAt: '2026-12-24T00:00:00Z',
  }
}

describe('branch colors [FR-MAP-09]', () => {
  it('uses the same hues as the CSS tokens', () => {
    const [light, dark] = readFileSync('src/ui/tokens.css', 'utf8').split('.dark {')
    for (const [css, hexes] of [
      [light!, BRANCH_HEXES.light],
      [dark!, BRANCH_HEXES.dark],
    ] as const) {
      hexes.forEach((hex, index) => expect(css).toContain(`--branch-${index + 1}: ${hex}`))
    }
  })

  it('never gives two neighboring main topics the same hue', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `topic-${i}`)
    const hues = ids.map((id) => assignBranchIndexes(ids).get(id))
    hues.slice(1).forEach((hue, i) => expect(hue).not.toBe(hues[i]))
  })

  it('gives a node its own color, else the one of its main topic', () => {
    const { state } = buildTree([
      { path: 'a', node: meta('a', 'a0') },
      { path: 'a/child', node: meta('child', 'a0') },
      { path: 'a/red', node: meta('red', 'a1', '#123456') },
      { path: 'b', node: meta('b', 'a1', BRANCH_HEXES.light[2]) },
      { path: 'b/deep', node: meta('deep', 'a0') },
    ])
    expect(branchColorOf(state, 'child')).toBe(branchColorOf(state, 'a'))
    expect(branchColorOf(state, 'a')).toMatch(/^var\(--branch-[1-8]\)$/)
    expect(branchColorOf(state, 'red')).toBe('#123456')
    // Picked in the light theme; the token shows the same hue in the dark one.
    expect(branchColorOf(state, 'deep')).toBe('var(--branch-3)')
    expect(branchColorOf(state, VIRTUAL_ROOT_ID)).toBeNull()
  })

  it('recognizes palette colors of both themes', () => {
    expect(paletteIndexOf(BRANCH_HEXES.dark[4].toUpperCase())).toBe(4)
    expect(paletteIndexOf(BRANCH_HEXES.light[4])).toBe(4)
    expect(paletteIndexOf('#123456')).toBeNull()
  })
})
