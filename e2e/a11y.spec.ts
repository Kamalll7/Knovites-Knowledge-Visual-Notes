import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { FakeGitHub } from '../src/testing/fake-github/index'
import { VIEWPORT, settle } from './canvas-helpers'
import { META_FILE, canvasFile, connectToNotes, nodeFile, serveFakeGitHub } from './sync-helpers'

const PWN = '01KZ0000000000000000000001'
const HEAP = '01KZ0000000000000000000002'
const NOTES = {
  ...META_FILE,
  'pwn/node.json': nodeFile(PWN, 'PWN').replace('"status": "none"', '"status": "practiced"'),
  'pwn/canvas.json': canvasFile({
    e_aaaaaaaa: { text: 'Original text' },
    e_bbbbbbbb: { text: 'Second box', x: 460 },
  }),
  'pwn/heap/node.json': nodeFile(HEAP, 'Heap')
    .replace('"tags": []', '"tags": ["heap"]')
    .replace('"status": "none"', '"status": "learning"'),
}

/** WCAG 2.1 A and AA (`docs/spec-ui-nfr.md` §7.4). Every violation counts, not only serious ones. */
async function check(page: Page, view: string) {
  await settle(page)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  const found = violations.flatMap(({ id, impact, nodes }) =>
    nodes.map(
      (node) => `${view}: ${id} (${impact}) ${node.target.join(' ')} ${node.any[0]?.message ?? ''}`,
    ),
  )
  expect.soft(found).toEqual([])
}

async function openWithNotes(page: Page, theme: string): Promise<FakeGitHub> {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(VIEWPORT)
  await page.addInitScript((value) => localStorage.setItem('knovites.theme', value), theme)
  const github = new FakeGitHub()
  await github.commitFiles(NOTES)
  await serveFakeGitHub(page, github)
  return github
}

// A scan reads the whole page, and there are up to eight per test.
test.setTimeout(90_000)

const status = (page: Page) => page.getByTestId('sync-indicator')

for (const theme of ['dark', 'light'] as const) {
  test.describe(`no accessibility violations, ${theme} theme [T7.3, spec-ui-nfr §7.4]`, () => {
    test('start and map', async ({ page }) => {
      const github = await openWithNotes(page, theme)
      await page.goto('/')
      await expect(page.getByTestId('map-empty-state')).toBeVisible()
      await check(page, 'welcome')
      await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
      await check(page, 'connect dialog')
      await page.keyboard.press('Escape')
      await connectToNotes(page, github)
      await expect(status(page)).toHaveAttribute('data-status', 'synced')

      await page.keyboard.press('ArrowDown')
      await check(page, 'map')
      await page.getByTestId('node-action-more').click()
      await check(page, 'node menu')
      await page.getByTestId('node-action-delete').click()
      await expect(page.getByTestId('delete-node-dialog')).toBeVisible()
      await check(page, 'delete dialog')
      await page.keyboard.press('Escape')
      await page.getByTestId('map-view-mode-outline').click()
      await check(page, 'outline')

      await page.keyboard.press('Control+K')
      await page.getByTestId('palette-input').fill('p')
      await expect(page.getByTestId('palette-node').first()).toBeVisible()
      await check(page, 'palette')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Shift+?')
      await expect(page.getByTestId('shortcuts-dialog')).toBeVisible()
      await check(page, 'shortcuts')
    })

    test('node page', async ({ page }) => {
      const github = await openWithNotes(page, theme)
      await connectToNotes(page, github)
      await page.goto(`/#/n/${PWN}`)
      const card = page.getByTestId('canvas-text-node-e_aaaaaaaa')
      await expect(card).toBeVisible()
      await check(page, 'page')
      for (const tab of ['Children', 'Info']) {
        await page.getByRole('tab', { name: tab }).click()
        await check(page, `page, ${tab}`)
      }
      await card.click()
      await check(page, 'selected element')
      await card.dblclick()
      await page.keyboard.press('Control+A')
      await check(page, 'text editing')
      await page.goto(`/#/n/${HEAP}`)
      await expect(page.getByText('Empty canvas')).toBeVisible()
      await check(page, 'empty page')
      await page.goto('/#/nowhere')
      await check(page, 'not found')
    })

    test('sync and settings', async ({ page }) => {
      const github = await openWithNotes(page, theme)
      await connectToNotes(page, github)
      await page.goto(`/#/n/${PWN}`)
      const card = page.getByTestId('canvas-text-node-e_aaaaaaaa')
      await card.dblclick()
      await page.keyboard.press('Control+End')
      await page.keyboard.type(' mine')
      await page.keyboard.press('Escape')
      await github.commitFiles({
        'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Original text, theirs' } }),
      })
      await page.keyboard.press('Control+S')
      await expect(status(page)).toHaveAttribute('data-status', 'conflict')
      const review = page.getByRole('button', { name: 'Review', exact: true })
      await expect(review).toBeVisible()
      await check(page, 'toast')
      await review.click()
      await expect(page.getByTestId('conflict-item')).toHaveCount(1)
      await check(page, 'conflict dialog')
      await page.keyboard.press('Escape')
      await status(page).click()
      await check(page, 'sync panel')
      await page.keyboard.press('Escape')

      await page.goto('/#/settings')
      await expect(page.getByTestId('storage-card')).toContainText('used of')
      await check(page, 'settings')
      await page.getByRole('button', { name: 'Reset local data' }).click()
      await check(page, 'reset dialog')
    })
  })
}
