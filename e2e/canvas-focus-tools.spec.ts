import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  openSeededHome,
  readRootElements,
  waitSaved,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/m4-tools-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)
const workspace = (page: Page) => page.getByTestId('canvas-workspace')
const TEXT_ID = 'e_text0002'

function paragraphs(content: unknown): string[] {
  const doc = content as { content?: Array<{ content?: Array<{ text?: string }> }> }
  return (doc.content ?? []).map((p) => (p.content ?? []).map((t) => t.text ?? '').join(''))
}

async function zoomOf(page: Page): Promise<{ x: number; y: number; zoom: number }> {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.react-flow__viewport')!
    const m = new DOMMatrix(getComputedStyle(el).transform)
    return { x: m.e, y: m.f, zoom: m.a }
  })
}

/** A point on empty canvas (no element, toolbar, or panel underneath). */
async function emptyPoint(page: Page) {
  const point = await page.evaluate(() => {
    const area = document
      .querySelector('[data-testid="canvas-drop-target"]')!
      .getBoundingClientRect()
    for (let y = area.bottom - 40; y > area.top; y -= 20) {
      for (let x = area.left + 120; x < area.right - 260; x += 20) {
        const free = [0, 60, 120, 200].every((dx) =>
          [0, -60, -120].every((dy) =>
            document.elementFromPoint(x + dx, y + dy)?.classList.contains('react-flow__pane'),
          ),
        )
        if (free) return { x, y }
      }
    }
    return null
  })
  expect(point).not.toBeNull()
  return point!
}

test.describe('Canvas focus and tools [M4 close, FR-CVS-01, FR-CVS-02, FR-TXT-01]', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
    await openSeededHome(page)
  })

  for (const via of ['font picker', 'bold button'] as const) {
    test(`a format from the ${via} right after selecting text applies to that text`, async ({
      page,
    }) => {
      await page.getByTestId(`canvas-text-node-${TEXT_ID}`).dblclick()
      const editor = page.getByTestId(`canvas-editor-${TEXT_ID}`)
      await expect(editor).toBeFocused()
      await expect(page.getByTestId('canvas-format-font')).toBeVisible()
      await page.keyboard.press('Control+End')
      // One task, so the browser cannot report the new selection before the format is applied.
      const selected = await page.evaluate((useFont) => {
        const selection = document.getSelection()!
        selection.modify('extend', 'backward', 'word')
        const text = selection.toString()
        if (useFont) {
          const select = document.querySelector<HTMLSelectElement>(
            '[data-testid="canvas-format-font"]',
          )!
          select.focus()
          select.value = 'lora'
          select.dispatchEvent(new Event('change', { bubbles: true }))
        } else {
          document.querySelector<HTMLElement>('[aria-label^="Bold"]')!.click()
        }
        return text
      }, via === 'font picker')
      expect(selected).not.toBe('')
      const formatted = via === 'font picker' ? 'span[style*="Lora"]' : 'strong'
      await expect(editor.locator(formatted).last()).toHaveText(selected)
    })
  }

  test('typing continues in the note after picking a color, a highlight, or a link', async ({
    page,
  }) => {
    const editor = page.getByTestId(`canvas-editor-${TEXT_ID}`)
    await page.getByTestId(`canvas-card-surface-${TEXT_ID}`).dblclick({
      position: { x: 60, y: 20 },
    })
    await expect(workspace(page)).toHaveAttribute('data-editing-id', TEXT_ID)

    // Mouse: color.
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('one')
    await page.keyboard.press('Shift+Home')
    await page.getByTestId('canvas-format-color').click()
    await page.getByTestId('canvas-format-color-success').click()
    await expect(page.getByTestId('canvas-format-color-success')).toHaveCount(0)
    await expect(editor).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')

    // Mouse: highlight.
    await page.keyboard.press('Shift+Home')
    await page.getByTestId('canvas-format-highlight').click()
    await page.getByTestId('canvas-format-highlight-accent').click()
    await expect(page.getByTestId('canvas-format-highlight-accent')).toHaveCount(0)
    await expect(editor).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('three')

    // Keyboard inside the popover: link (its input takes focus on open), applied with Enter.
    await page.keyboard.press('Shift+Home')
    await page.getByTestId('canvas-format-link').click()
    await expect(page.getByTestId('canvas-link-input')).toBeFocused()
    await page.keyboard.type('https://example.com')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('canvas-link-input')).toHaveCount(0)
    await expect(editor).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('four')

    // Dismissing a popover with Escape keeps the edit session and the caret.
    await page.getByTestId('canvas-format-color').click()
    await expect(page.getByTestId('canvas-format-color-success')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('canvas-format-color-success')).toHaveCount(0)
    await expect(workspace(page)).toHaveAttribute('data-editing-id', TEXT_ID)
    await expect(editor).toBeFocused()
    await page.keyboard.type('!')

    await page.keyboard.press('Escape')
    await expect(workspace(page)).not.toHaveAttribute('data-editing-id')
    await waitSaved(page)
    const stored = (await readRootElements(page))[TEXT_ID]!
    expect(paragraphs(stored.content)).toEqual(['one', 'two', 'three', 'four!'])
    const json = JSON.stringify(stored.content)
    expect(json).toContain('"color":"success"')
    expect(json).toContain('"href":"https://example.com"')
  })

  test('Enter activates a focused button or link instead of entering edit mode', async ({
    page,
  }) => {
    await page.getByTestId(`canvas-card-surface-${TEXT_ID}`).click({ position: { x: 60, y: 20 } })
    await expect(workspace(page)).toHaveAttribute('data-selected-count', '1')
    await page.getByTestId('canvas-duplicate').focus()
    await page.keyboard.press('Enter')
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await expect(workspace(page)).not.toHaveAttribute('data-editing-id')
    await page.getByRole('link', { name: 'Back to map' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/(\?.*)?$/)
  })

  test('"Add text" lands in view after panning and is ready to type', async ({ page }) => {
    // Pan far away from the origin first: the new box must appear where the user is looking.
    const start = await emptyPoint(page)
    await page.mouse.move(start.x, start.y)
    await page.mouse.wheel(4000, 3000)
    await expect.poll(async () => (await zoomOf(page)).x).toBeLessThan(-1500)
    await page.getByTestId('canvas-add-text').click()
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await expect(workspace(page)).toHaveAttribute('data-editing-id', /^e_/)
    const id = (await workspace(page).getAttribute('data-editing-id'))!
    await expect(page.getByTestId(`canvas-editor-${id}`)).toBeInViewport({ ratio: 0.99 })
    await page.keyboard.type('typed at once')
    await page.keyboard.press('Escape')
    await waitSaved(page)
    const stored = (await readRootElements(page))[id]!
    expect(stored.w).toBe(320)
    expect(paragraphs(stored.content)).toEqual(['typed at once'])
  })

  test('Text tool: drag draws a box of that width, a click makes a 320 box', async ({ page }) => {
    const { zoom } = await zoomOf(page)
    const from = await emptyPoint(page)
    await page.keyboard.press('t')
    await page.mouse.move(from.x + 200, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 80, from.y - 50, { steps: 6 })
    await page.mouse.move(from.x, from.y - 100, { steps: 6 })
    await capture(page, 'm4-text-tool-drag-dark.png')
    await page.mouse.up()
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await expect(workspace(page)).toHaveAttribute('data-tool', 'select')
    const id = (await workspace(page).getAttribute('data-editing-id'))!
    await page.keyboard.type('drawn')
    await page.keyboard.press('Escape')
    await waitSaved(page)
    const drawn = (await readRootElements(page))[id]!
    expect(Math.abs(drawn.w - Math.max(160, 200 / zoom))).toBeLessThanOrEqual(3)
    expect(paragraphs(drawn.content)).toEqual(['drawn'])
    // Top-left of the drawn area, even though the drag went right-to-left and bottom-to-top.
    const surface = (await page.getByTestId(`canvas-card-surface-${id}`).boundingBox())!
    expect(Math.abs(surface.x - from.x)).toBeLessThanOrEqual(3)
    expect(Math.abs(surface.y - (from.y - 100))).toBeLessThanOrEqual(3)

    await page.keyboard.press('Escape')

    // Drawing across an existing element must not leave a group selection over the new box.
    const image = (await page.getByTestId('canvas-image-node-e_img00001').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.move(image.x + image.width - 60, image.y - 12)
    await page.mouse.down()
    await page.mouse.move(image.x + image.width, image.y + 60, { steps: 6 })
    await page.mouse.move(image.x + image.width + 50, image.y + 80, { steps: 6 })
    await page.mouse.up()
    await expect(workspace(page)).toHaveAttribute('data-element-count', '5')
    await expect(workspace(page)).toHaveAttribute('data-selected-count', '1')
    await expect(page.locator('.react-flow__nodesselection-rect')).toHaveCount(0)
    const over = (await workspace(page).getAttribute('data-editing-id'))!
    await page.keyboard.type('over the image')
    await page.getByTestId(`canvas-editor-${over}`).click()
    await expect(workspace(page)).toHaveAttribute('data-editing-id', over)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    const at = await emptyPoint(page)
    await page.keyboard.press('t')
    await page.mouse.click(at.x, at.y)
    await expect(workspace(page)).toHaveAttribute('data-element-count', '6')
    await expect(workspace(page)).toHaveAttribute('data-editing-id', /^e_/)
    const clicked = (await workspace(page).getAttribute('data-editing-id'))!
    await waitSaved(page)
    expect((await readRootElements(page))[clicked]!.w).toBe(320)
  })

  test('pan with Space + drag and middle button, zoom with Ctrl + wheel, fit with Shift+1', async ({
    page,
  }) => {
    const point = await emptyPoint(page)
    await page.mouse.move(point.x, point.y)
    const start = await zoomOf(page)

    await page.keyboard.down('Space')
    await page.mouse.down()
    await page.mouse.move(point.x + 90, point.y - 40, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.up('Space')
    // The viewport updates on the next frame, and d3 only pans after the first move (18 px).
    await expect.poll(async () => (await zoomOf(page)).x - start.x).toBeGreaterThan(60)
    expect((await zoomOf(page)).y - start.y).toBeLessThan(-25)
    await expect(workspace(page)).toHaveAttribute('data-selected-count', '0')

    const panned = await zoomOf(page)
    await page.mouse.move(point.x, point.y)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(point.x - 50, point.y, { steps: 5 })
    await page.mouse.up({ button: 'middle' })
    await expect.poll(async () => (await zoomOf(page)).x - panned.x).toBeLessThan(-30)

    await page.keyboard.down('Control')
    await page.mouse.wheel(0, 300)
    await page.keyboard.up('Control')
    await expect.poll(async () => (await zoomOf(page)).zoom).toBeLessThan(start.zoom * 0.95)

    await page.keyboard.press('Shift+Digit1')
    for (const id of ['canvas-text-node-e_text0001', 'canvas-image-node-e_img00001']) {
      await expect(page.getByTestId(id)).toBeInViewport({ ratio: 0.99 })
    }
    // Nothing sits under the toolbar, the zoom controls, or the edge of the canvas.
    const area = (await page.getByTestId('canvas-drop-target').boundingBox())!
    const first = (await page.getByTestId('canvas-text-node-e_text0001').boundingBox())!
    const last = (await page.getByTestId('canvas-image-node-e_img00001').boundingBox())!
    expect(first.x - area.x).toBeGreaterThanOrEqual(56)
    expect(first.y - area.y).toBeGreaterThanOrEqual(60)
    expect(area.x + area.width - (last.x + last.width)).toBeGreaterThanOrEqual(28)
    const fitted = await zoomOf(page)
    await page.locator('.react-flow__controls-fitview').click()
    await expect.poll(async () => (await zoomOf(page)).zoom).toBeCloseTo(fitted.zoom, 3)
  })

  test('dotted background can be turned off and the choice survives a reload', async ({ page }) => {
    const dots = page.locator('.react-flow__background pattern')
    const toggle = page.getByTestId('canvas-grid-toggle')
    await expect(dots).toHaveCount(1)
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await capture(page, 'm4-grid-on-dark.png')
    await toggle.click()
    await expect(dots).toHaveCount(0)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await capture(page, 'm4-grid-off-dark.png')
    await page.reload()
    await expect(page.getByTestId('canvas-text-node-e_text0001')).toBeVisible()
    await expect(dots).toHaveCount(0)
    await page.getByTestId('canvas-grid-toggle').click()
    await expect(dots).toHaveCount(1)
  })
})
