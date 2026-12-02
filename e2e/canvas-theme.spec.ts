import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  readRootElements,
  seedRootCanvas,
  settle,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t46-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const TOKENS = ['accent', 'warning', 'success', 'danger', 'violet'] as const
const HIGHLIGHTS = ['warning', 'success', 'accent', 'danger'] as const

const t = (text: string, marks?: Array<Record<string, unknown>>) => ({
  type: 'text',
  text,
  ...(marks ? { marks } : {}),
})

function card(id: string, x: number, y: number, bg: string, border: string, content: unknown) {
  return [
    id,
    {
      type: 'text',
      x,
      y,
      w: 220,
      z: `a${x}${y}`,
      style: { bg, border },
      content,
      updatedAt: '2026-12-02T10:00:00Z',
    },
  ] as const
}

const colorsParagraph = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        t('Auto text '),
        ...TOKENS.map((token) => t(`${token} `, [{ type: 'textStyle', attrs: { color: token } }])),
      ],
    },
    {
      type: 'paragraph',
      content: HIGHLIGHTS.map((token) =>
        t(`${token} `, [{ type: 'highlight', attrs: { color: token } }]),
      ),
    },
  ],
}

const THEME_DOC = {
  schema: 2,
  elements: Object.fromEntries([
    card('e_auto0001', 0, 0, 'auto', 'auto', colorsParagraph),
    card('e_none0001', 260, 0, 'none', 'none', colorsParagraph),
    ...TOKENS.map((token, i) =>
      card(
        `e_tok${token.slice(0, 5).padEnd(5, '0')}`,
        (i % 3) * 260,
        200 + Math.floor(i / 3) * 200,
        token,
        token,
        colorsParagraph,
      ),
    ),
  ]),
}

interface Sample {
  id: string
  cardBg: string
  cardBorder: string
  canvasBg: string
  runs: Array<{ label: string; color: string; bg: string }>
  vars: Record<string, string>
}

/** Reads computed colours, resolving CSS variables to rgb() through a probe element. */
async function sample(page: Page): Promise<Sample[]> {
  return page.evaluate(() => {
    const probe = document.createElement('div')
    // The global reduced-motion rule keeps a 1 ms transition on everything; getComputedStyle would
    // return the transition's start value, so the probe opts out.
    probe.style.setProperty('transition', 'none', 'important')
    document.body.appendChild(probe)
    const root = getComputedStyle(document.documentElement)
    const resolve = (cssVar: string) => {
      probe.style.setProperty('color', root.getPropertyValue(cssVar).trim())
      return getComputedStyle(probe).color
    }
    const names = [
      '--fg',
      '--bg',
      '--surface',
      '--border',
      ...['accent', 'warning', 'success', 'danger', 'violet'].flatMap((t) => [
        `--canvas-text-${t}`,
        `--canvas-card-bg-${t}`,
        `--canvas-card-border-${t}`,
      ]),
      ...['warning', 'success', 'accent', 'danger'].flatMap((t) => [
        `--canvas-hl-${t}-bg`,
        `--canvas-hl-${t}-fg`,
      ]),
    ]
    const vars = Object.fromEntries(names.map((n) => [n, resolve(n)]))
    probe.remove()
    const canvasBg = vars['--bg']!
    return Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid^="canvas-card-surface-"]'),
    ).map((surface) => {
      const cs = getComputedStyle(surface)
      const runs: Array<{ label: string; color: string; bg: string }> = []
      surface.querySelectorAll<HTMLElement>('p > *, p').forEach((el) => {
        if (el.tagName === 'P') return
        runs.push({
          label: (el.textContent ?? '').trim(),
          color: getComputedStyle(el).color,
          bg: getComputedStyle(el).backgroundColor,
        })
      })
      const firstP = surface.querySelector('p')!
      runs.push({ label: 'Auto', color: getComputedStyle(firstP).color, bg: 'rgba(0, 0, 0, 0)' })
      return {
        id: surface.dataset['testid']!.replace('canvas-card-surface-', ''),
        cardBg: cs.backgroundColor,
        cardBorder: cs.borderTopColor,
        canvasBg,
        runs,
        vars,
      }
    })
  })
}

function rgb(value: string): [number, number, number, number] {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(value)
  if (!m) throw new Error(`not a colour: ${value}`)
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
}

function luminance([r, g, b]: [number, number, number, number]): number {
  const ch = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

function contrast(fg: string, bg: string): number {
  const a = luminance(rgb(fg))
  const b = luminance(rgb(bg))
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const opaque = (value: string) => rgb(value)[3] > 0

function assertTheme(samples: Sample[], theme: string) {
  expect(samples.length).toBe(7)
  for (const s of samples) {
    const v = s.vars
    if (s.id === 'e_auto0001') {
      expect(s.cardBg, `${theme} auto bg`).toBe(v['--surface'])
      expect(s.cardBorder, `${theme} auto border`).toBe(v['--border'])
    } else if (s.id === 'e_none0001') {
      expect(opaque(s.cardBg), `${theme} none bg transparent`).toBe(false)
      expect(opaque(s.cardBorder), `${theme} none border transparent`).toBe(false)
    } else {
      const token = TOKENS.find((tk) => s.id === `e_tok${tk.slice(0, 5).padEnd(5, '0')}`)!
      expect(s.cardBg, `${theme} ${token} bg`).toBe(v[`--canvas-card-bg-${token}`])
      expect(s.cardBorder, `${theme} ${token} border`).toBe(v[`--canvas-card-border-${token}`])
    }
    const surfaceBg = opaque(s.cardBg) ? s.cardBg : s.canvasBg
    for (const run of s.runs) {
      const token = run.label
      if (token === 'Auto' || token === 'Auto text') {
        expect(run.color, `${theme} ${s.id} Auto follows --fg`).toBe(v['--fg'])
      } else if (opaque(run.bg)) {
        expect(run.bg, `${theme} ${s.id} highlight ${token}`).toBe(v[`--canvas-hl-${token}-bg`])
        expect(run.color, `${theme} ${s.id} highlight fg ${token}`).toBe(
          v[`--canvas-hl-${token}-fg`],
        )
      } else {
        expect(run.color, `${theme} ${s.id} text ${token}`).toBe(v[`--canvas-text-${token}`])
      }
      const bg = opaque(run.bg) ? run.bg : surfaceBg
      expect(
        contrast(run.color, bg),
        `${theme} ${s.id} "${token}" contrast`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  }
}

test.describe('Canvas box styles and Auto colours follow the theme [T4.6, FR-CVS-05]', () => {
  test('cards, text tokens, and highlights recolour live on theme switch and stay WCAG AA', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
    await page.goto('/#/n/__root__')
    await expect(page.getByTestId('canvas-workspace')).toBeVisible()
    await seedRootCanvas(page, THEME_DOC)
    await page.reload()
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '7')
    await page.getByTestId('node-page-panel-toggle').click()
    await page.locator('.react-flow__controls-fitview').click()

    const dark = await sample(page)
    assertTheme(dark, 'dark')
    await capture(page, 't4.6-styles-dark.png')

    // Live switch (no reload): static renderer output is cached per doc, colours come from CSS vars.
    await page.getByRole('button', { name: 'Switch to light theme' }).click()
    await expect(page.locator('html')).toHaveClass(/light/)
    await settle(page)
    const light = await sample(page)
    assertTheme(light, 'light')
    expect(light.find((s) => s.id === 'e_auto0001')!.runs.at(-1)!.color).not.toBe(
      dark.find((s) => s.id === 'e_auto0001')!.runs.at(-1)!.color,
    )
    await capture(page, 't4.6-styles-light.png')

    // Picking styles through the selection toolbar persists tokens (never hex) and re-renders live.
    await page.getByTestId('canvas-card-surface-e_auto0001').click({ position: { x: 8, y: 8 } })
    await page.getByTestId('canvas-style-bg-trigger').click()
    await page.getByTestId('canvas-style-bg-success').click()
    await page.keyboard.press('Escape')
    await page.getByTestId('canvas-style-border-trigger').click()
    await page.getByTestId('canvas-style-border-violet').click()
    await page.keyboard.press('Escape')
    await expect
      .poll(async () => (await readRootElements(page))['e_auto0001']?.style)
      .toEqual({ bg: 'success', border: 'violet' })
    const picked = (await sample(page)).find((s) => s.id === 'e_auto0001')!
    expect(picked.cardBg).toBe(picked.vars['--canvas-card-bg-success'])
    expect(picked.cardBorder).toBe(picked.vars['--canvas-card-border-violet'])
    await page.reload()
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '7')
    const reloaded = (await sample(page)).find((s) => s.id === 'e_auto0001')!
    expect(reloaded.cardBg).toBe(reloaded.vars['--canvas-card-bg-success'])
    expect(reloaded.cardBorder).toBe(reloaded.vars['--canvas-card-border-violet'])

    expect(errors).toEqual([])
  })
})
