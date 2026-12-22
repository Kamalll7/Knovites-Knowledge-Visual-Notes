import { expect, test, type Page } from '@playwright/test'
import { VIEWPORT, capture as captureTo } from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/node-page-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

async function addChild(page: Page, title: string, type?: string) {
  await page.getByTestId('node-page-add-child-title').fill(title)
  if (type) await page.getByTestId('node-page-add-child-type').selectOption(type)
  await page.getByTestId('node-page-add-child-title').press('Enter')
  await expect(
    page.getByTestId('node-page-children').getByRole('link', { name: title }),
  ).toBeVisible()
}

test('node page: children, rename, type, status, tags, info, and back to the focused map node [FR-PAGE-01, FR-PAGE-03, FR-PAGE-04]', async ({
  page,
  context,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(VIEWPORT)

  // Home → top-level node → children, all from the page.
  await page.goto('/#/n/__root__')
  await page.getByRole('tab', { name: 'Children' }).click()
  await addChild(page, 'Binary Exploitation', 'category')
  await page.getByTestId('node-page-children').getByRole('link').click()
  await expect(page.getByRole('heading', { name: 'Binary Exploitation' })).toBeVisible()
  await addChild(page, 'Heap')
  await addChild(page, 'Stack', 'technique')
  await page.getByTestId('node-page-children').getByRole('link', { name: 'Stack' }).click()
  await expect(page.getByRole('heading', { name: 'Stack', exact: true })).toBeVisible()

  // Rename: Escape discards, Enter saves and returns focus to the title.
  await page.getByTestId('node-page-title').click()
  await page.keyboard.type('Discarded')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Stack', exact: true })).toBeVisible()
  await expect(page.getByTestId('node-page-title')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Stack buffer overflow')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Stack buffer overflow' })).toBeVisible()
  await expect(page.getByTestId('node-page-breadcrumb')).toContainText('Stack buffer overflow')

  // Type, status, tags. A discarded tag draft is not saved.
  await page.getByTestId('node-page-type').selectOption('challenge')
  await page.getByTestId('node-page-status').selectOption('learning')
  await page.getByTestId('node-page-tag-add').click()
  await page.keyboard.type('stack')
  await page.keyboard.press('Enter')
  await page.keyboard.type('rop')
  await page.keyboard.press('Enter')
  await page.keyboard.type('nope')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('node-page-tag-stack')).toBeVisible()
  await expect(page.getByTestId('node-page-tag-rop')).toBeVisible()
  await page.getByRole('button', { name: 'Remove tag stack' }).click()
  await expect(page.getByTestId('node-page-tag-stack')).toHaveCount(0)
  await addChild(page, 'ret2win', 'challenge')
  await capture(page, 'm4-node-page-children-dark.png')

  await page.getByRole('tab', { name: 'Info' }).click()
  await expect(page.getByTestId('node-page-path')).toHaveText('binary-exploitation/stack')
  await page.getByTestId('node-page-copy-id').click()
  const id = page.url().split('/').pop()!
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id)
  await capture(page, 'm4-node-page-info-dark.png')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()
  await capture(page, 'm4-node-page-info-light.png')
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()

  // Everything survives a reload.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Stack buffer overflow' })).toBeVisible()
  await expect(page.getByTestId('node-page-type')).toHaveValue('challenge')
  await expect(page.getByTestId('node-page-status')).toHaveValue('learning')
  await expect(page.getByTestId('node-page-tag-rop')).toBeVisible()
  await expect(page.getByTestId('node-page-tag-nope')).toHaveCount(0)

  // Back to map focuses this node, also after reloading the map.
  await page.getByRole('link', { name: 'Back to map' }).click()
  const toolbar = page.getByTestId('node-action-toolbar')
  await expect(toolbar).toContainText('Stack buffer overflow')
  await capture(page, 'm4-back-to-map-focused-dark.png')
  await page.reload()
  await expect(toolbar).toContainText('Stack buffer overflow')
  expect(errors).toEqual([])
})
