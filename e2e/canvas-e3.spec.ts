import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  comparePngs,
  dragBy,
  readRootElements,
  settle,
  waitSaved,
} from './canvas-helpers'

/**
 * E3 (docs/testing.md §9.4) as one flow: create text, format (font, size, color, code), paste an
 * image from a simulated clipboard, drag, resize, reload — the layout is identical afterwards.
 */

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/e3-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)
const workspace = (page: Page) => page.getByTestId('canvas-workspace')

async function layoutOf(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.react-flow__node')]
      .map((node) => {
        const rect = node.getBoundingClientRect()
        return {
          id: node.dataset['id'],
          x: Math.round(rect.x * 10) / 10,
          y: Math.round(rect.y * 10) / 10,
          w: Math.round(rect.width * 10) / 10,
          h: Math.round(rect.height * 10) / 10,
        }
      })
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
  )
}

/** The fit button moves the view a few frames after the click: read once nothing moves any more. */
async function settledLayout(page: Page) {
  await settle(page)
  let previous = ''
  await expect
    .poll(
      async () => {
        const current = JSON.stringify(await layoutOf(page))
        const still = current === previous
        previous = current
        return still
      },
      { intervals: [150] },
    )
    .toBe(true)
  return layoutOf(page)
}

test('E3: create, format, paste image, drag, resize, reload with identical layout [T4.9, E3, FR-CVS-01..07, FR-TXT-01, FR-IMG-01]', async ({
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
  await expect(workspace(page)).toHaveAttribute('data-element-count', '0')
  await page.getByTestId('node-page-panel-toggle').click()

  // 1. Create a text box (empty canvas → "Add text"), then edit it.
  await page.getByTestId('canvas-empty-add-text').click()
  await expect(workspace(page)).toHaveAttribute('data-element-count', '1')
  const textId = (await page.locator('.react-flow__node').first().getAttribute('data-id'))!
  await expect(workspace(page)).toHaveAttribute('data-editing-id', textId)
  await page.keyboard.type('Heap notes')
  await page.keyboard.press('Enter')
  await page.keyboard.type('tcache poisoning')

  // 2. Format: font, size, color on the paragraph; a code block below.
  await page.keyboard.press('Shift+Home')
  await page.getByTestId('canvas-format-font').selectOption('lora')
  await page.getByTestId('canvas-format-size-up').click()
  await page.getByTestId('canvas-format-size-up').click()
  await expect(page.getByTestId('canvas-format-size')).toHaveValue('18')
  await page.getByTestId('canvas-format-color').click()
  await page.getByTestId('canvas-format-color-success').click()
  // Keep typing straight away: the caret must still be in the note after the color popover.
  await expect(page.getByTestId(`canvas-editor-${textId}`)).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('```c ')
  await page.keyboard.type('free(chunk);')
  await page.keyboard.press('Escape')
  await expect(workspace(page)).not.toHaveAttribute('data-editing-id')
  await waitSaved(page)

  const stored = (await readRootElements(page))[textId]!
  const json = JSON.stringify(stored.content)
  expect(json).toMatch(/"fontFamily":"[^"]*Lora/)
  expect(json).toContain('"fontSize":"18px"')
  expect(json).toContain('"color":"success"')
  expect(json).toContain('"type":"codeBlock"')
  expect(json).toContain('free(chunk);')
  await expect(page.getByTestId(`canvas-text-node-${textId}`)).toContainText('tcache poisoning')

  // 3. Paste an image from a simulated clipboard at the pointer.
  await page.mouse.click(5, VIEWPORT.height - 5)
  const card = (await page.getByTestId(`canvas-card-surface-${textId}`).boundingBox())!
  await page.mouse.move(card.x + card.width + 220, card.y + 120)
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 450)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#0ea5e9'
    ctx.fillRect(0, 0, 800, 450)
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 72px sans-serif'
    ctx.fillText('chunk', 60, 250)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    const data = new DataTransfer()
    data.items.add(new File([blob], 'clip.png', { type: 'image/png' }))
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  })
  await expect(workspace(page)).toHaveAttribute('data-element-count', '2')
  const imageId = (await page
    .locator('.react-flow__node-canvasImage')
    .first()
    .getAttribute('data-id'))!
  await expect(page.getByTestId(`canvas-image-node-${imageId}`)).toHaveAttribute(
    'data-asset-status',
    'ready',
  )

  // 4. Drag the text box, resize the image by its corner (ratio locked).
  let before = await readRootElements(page)
  await page.getByTestId(`canvas-card-surface-${textId}`).click({ position: { x: 20, y: 12 } })
  await dragBy(page, `canvas-card-surface-${textId}`, 40, 120)
  await waitSaved(page, before)
  before = await readRootElements(page)
  await page.getByTestId(`canvas-image-node-${imageId}`).click({ position: { x: 30, y: 30 } })
  await dragBy(page, `canvas-resize-${imageId}-bottom-right`, 80, 10)
  await waitSaved(page, before)
  const finalDoc = await readRootElements(page)
  expect(finalDoc[textId]!.y).toBeGreaterThan(before[textId]!.y - 1)
  const img = finalDoc[imageId]!
  expect(img.w).toBeGreaterThan(before[imageId]!.w)
  expect(img.h! / img.w).toBeCloseTo(450 / 800, 2)

  // 5. Same viewport before and after reload (fit view), then compare layout and pixels.
  await page.mouse.click(5, VIEWPORT.height - 5)
  await page.locator('.react-flow__controls-fitview').click()
  await page.mouse.move(5, VIEWPORT.height - 5)
  const layoutBefore = await settledLayout(page)
  const shotBefore = await page
    .getByTestId('canvas-drop-target')
    .screenshot({ animations: 'disabled' })
  await capture(page, 'e3-before-reload-dark.png')

  await page.reload()
  await expect(workspace(page)).toHaveAttribute('data-element-count', '2')
  await expect(page.getByTestId(`canvas-image-node-${imageId}`)).toHaveAttribute(
    'data-asset-status',
    'ready',
  )
  // The panel opens by default at this width: hide it again so the canvas has the same size.
  await page.getByTestId('node-page-panel-toggle').click()
  // The canvas learns its new width a frame later; fitting before that centers on the old one.
  await settle(page)
  await page.locator('.react-flow__controls-fitview').click()
  await page.mouse.move(5, VIEWPORT.height - 5)
  expect(await readRootElements(page)).toEqual(finalDoc)
  expect(await settledLayout(page)).toEqual(layoutBefore)
  const shotAfter = await page
    .getByTestId('canvas-drop-target')
    .screenshot({ animations: 'disabled' })
  const diff = comparePngs(shotBefore, shotAfter, 0)
  test.info().annotations.push({ type: 'reload-diff', description: JSON.stringify(diff) })
  expect(diff.sameSize).toBe(true)
  expect(diff.differing).toBe(0)
  await capture(page, 'e3-after-reload-dark.png')

  expect(errors).toEqual([])
})
