import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  center,
  dragBy,
  openSeededHome,
  readRootElements,
  waitSaved,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t44-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

async function viewportTransform(page: Page): Promise<string> {
  return page.locator('.react-flow__viewport').evaluate((el) => (el as HTMLElement).style.transform)
}

async function zoomLevel(page: Page): Promise<number> {
  const transform = await viewportTransform(page)
  const match = /scale\(([\d.]+)\)/.exec(transform)
  return match ? Number(match[1]) : NaN
}

function collectText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const n = node as { text?: string; content?: unknown[] }
  return (n.text ?? '') + (n.content ?? []).map(collectText).join('')
}

function collectMarks(
  node: unknown,
  out: Array<{ type: string; attrs?: Record<string, unknown> }> = [],
) {
  if (!node || typeof node !== 'object') return out
  const n = node as {
    marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
    content?: unknown[]
  }
  for (const mark of n.marks ?? []) out.push(mark)
  for (const child of n.content ?? []) collectMarks(child, out)
  return out
}

test.describe('Canvas text edit mode E2E [T4.4, FR-CVS-04, FR-TXT-01, E4]', () => {
  test('typing, selecting, and scrolling inside the editor never move the box; grip drags; toolbar formats; Esc / click outside exit', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('t44-theme-set')) {
        localStorage.setItem('knovites.theme', 'light')
        sessionStorage.setItem('t44-theme-set', '1')
      }
    })
    await page.setViewportSize(VIEWPORT)
    await openSeededHome(page)
    const workspace = page.getByTestId('canvas-workspace')

    // 1. Double-click enters edit mode: one live editor, floating toolbar, selection toolbar hidden.
    await page
      .getByTestId('canvas-card-surface-e_text0001')
      .dblclick({ position: { x: 40, y: 60 } })
    await expect(workspace).toHaveAttribute('data-editing-id', 'e_text0001')
    const editor = page.getByTestId('canvas-editor-e_text0001')
    await expect(editor).toBeFocused()
    await expect(page.locator('.ProseMirror')).toHaveCount(1)
    await expect(page.getByTestId('canvas-format-toolbar')).toBeVisible()
    await expect(page.getByTestId('canvas-selection-toolbar')).toHaveCount(0)
    await expect(page.getByTestId('canvas-drag-grip-e_text0001')).toBeVisible()

    const before = await readRootElements(page)
    const boxBefore = (await center(page, 'canvas-editing-card-surface-e_text0001')).box
    const viewportBefore = await viewportTransform(page)

    // 2. E4: typing (letters that are canvas shortcuts, Space, Backspace, Delete, arrows, brackets).
    await page.keyboard.press('End')
    await page.keyboard.type(' typed hti d[]')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Delete')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.keyboard.type('second line')
    await expect(workspace).toHaveAttribute('data-tool', 'select')
    await expect(workspace).toHaveAttribute('data-element-count', '3')
    await waitSaved(page, before)
    let els = await readRootElements(page)
    expect(els.e_text0001!.x).toBe(before.e_text0001!.x)
    expect(els.e_text0001!.y).toBe(before.e_text0001!.y)
    expect(collectText(els.e_text0001!.content)).toContain('typed hti d')
    expect(collectText(els.e_text0001!.content)).toContain('second line')

    // 3. Mouse-drag selection inside the editor and wheel over it do not move the box or the view.
    const surface = await center(page, 'canvas-editing-card-surface-e_text0001')
    await page.mouse.move(surface.box.x + 20, surface.box.y + 50)
    await page.mouse.down()
    await page.mouse.move(surface.box.x + 200, surface.box.y + 52, { steps: 8 })
    await page.mouse.up()
    // The drag selected text inside the editor (React Flow's `user-select: none` is overridden).
    expect(
      (await page.evaluate(() => window.getSelection()?.toString() ?? '')).length,
    ).toBeGreaterThan(3)
    await page.mouse.wheel(0, 300)
    await page.mouse.wheel(200, 0)
    const boxAfter = (await center(page, 'canvas-editing-card-surface-e_text0001')).box
    expect(Math.abs(boxAfter.x - boxBefore.x)).toBeLessThan(1)
    expect(Math.abs(boxAfter.y - boxBefore.y)).toBeLessThan(1)
    expect(await viewportTransform(page)).toBe(viewportBefore)
    await expect(workspace).toHaveAttribute('data-editing-id', 'e_text0001')

    // 4. Toolbar formatting keeps the session and persists through the shared serializer.
    await page.keyboard.press('ControlOrMeta+a')
    await page.getByTestId('canvas-format-bold').click()
    await page.getByTestId('canvas-format-font').selectOption('lora')
    await page.getByTestId('canvas-format-size-up').click()
    await expect(page.getByTestId('canvas-format-size')).toHaveValue('17')
    // textScale is 1: the effective-size indicator stays hidden (owner decision 2026-11-27).
    await expect(page.getByTestId('canvas-format-size-effective')).toHaveCount(0)
    await page.getByTestId('canvas-format-color').click()
    await page.getByTestId('canvas-format-color-accent').click()
    await expect(workspace).toHaveAttribute('data-editing-id', 'e_text0001')
    await waitSaved(page, els)
    await expect
      .poll(async () =>
        JSON.stringify(collectMarks((await readRootElements(page)).e_text0001!.content)),
      )
      .toContain('"color":"accent"')
    els = await readRootElements(page)
    const marks = collectMarks(els.e_text0001!.content)
    expect(marks.some((m) => m.type === 'bold')).toBe(true)
    const style = marks.find((m) => m.type === 'textStyle')
    expect(style?.attrs?.['fontFamily']).toContain('Lora')
    expect(style?.attrs?.['fontSize']).toBe('17px')

    // 5. The top-edge grip moves the box while editing; the session stays open.
    await page.keyboard.press('End')
    await dragBy(page, 'canvas-drag-grip-e_text0001', 80, 60)
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_text0001!.x).toBeGreaterThan(before.e_text0001!.x + 40)
    expect(els.e_text0001!.y).toBeGreaterThan(before.e_text0001!.y + 30)
    await expect(workspace).toHaveAttribute('data-editing-id', 'e_text0001')

    // Screenshot: edit mode with floating toolbar (light).
    await capture(page, 't4.4-edit-mode-light.png')

    // 6. Escape exits; the static renderer shows the edited text; selection kept.
    await page.keyboard.press('Escape')
    await expect(workspace).not.toHaveAttribute('data-editing-id', /.+/)
    await expect(page.locator('.ProseMirror')).toHaveCount(0)
    await expect(page.getByTestId('canvas-card-surface-e_text0001')).toContainText('second line')
    await expect(workspace).toHaveAttribute('data-selected-count', '1')

    // 7. Enter re-enters edit mode; clicking the empty pane exits.
    await page.keyboard.press('Enter')
    await expect(workspace).toHaveAttribute('data-editing-id', 'e_text0001')
    await page.mouse.click(VIEWPORT.width / 2 - 120, VIEWPORT.height - 80)
    await expect(workspace).not.toHaveAttribute('data-editing-id', /.+/)

    // 8. Toolbar keeps a constant screen size across zoom; entering edit below 0.7 zooms in.
    await page
      .getByTestId('canvas-card-surface-e_text0002')
      .dblclick({ position: { x: 30, y: 20 } })
    const toolbarAt1 = await page.getByTestId('canvas-format-toolbar').boundingBox()
    await page.keyboard.press('Escape')
    await page.locator('.react-flow__controls-zoomout').click()
    await page.locator('.react-flow__controls-zoomout').click()
    await page.locator('.react-flow__controls-zoomout').click()
    expect(await zoomLevel(page)).toBeLessThan(0.7)
    await page.getByTestId('canvas-card-surface-e_text0002').dblclick({ position: { x: 10, y: 8 } })
    await expect(workspace).toHaveAttribute('data-editing-id', 'e_text0002')
    await expect.poll(() => zoomLevel(page)).toBeGreaterThanOrEqual(0.7)
    const toolbarAfterZoom = await page.getByTestId('canvas-format-toolbar').boundingBox()
    expect(toolbarAfterZoom!.width).toBeCloseTo(toolbarAt1!.width, 0)
    expect(toolbarAfterZoom!.height).toBeCloseTo(toolbarAt1!.height, 0)
    await page.keyboard.press('Escape')

    // Switch to dark through the app toggle.
    await page.getByRole('button', { name: 'Switch to dark theme' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)

    // 9. Text tool: click on empty canvas creates a box already in edit mode.
    await page.getByTestId('canvas-tool-text').click()
    const beforeNew = await readRootElements(page)
    await page.mouse.click(VIEWPORT.width / 2 - 200, VIEWPORT.height - 120)
    await expect(workspace).toHaveAttribute('data-element-count', '4')
    await expect(workspace).toHaveAttribute('data-editing-id', /^e_/)
    await page.keyboard.type('Fresh idea')
    await waitSaved(page, beforeNew)
    await expect
      .poll(async () =>
        Object.values(await readRootElements(page)).some(
          (el) => collectText(el.content) === 'Fresh idea',
        ),
      )
      .toBe(true)

    // Screenshot: edit mode in dark theme with highlight popover open.
    await page.getByTestId('canvas-format-highlight').click()
    await capture(page, 't4.4-edit-mode-dark-highlight.png')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // 10. Reload persistence.
    await page.reload()
    await expect(page.getByTestId('canvas-card-surface-e_text0001')).toContainText('second line')
    await expect(page.getByText('Fresh idea')).toBeVisible()

    expect(errors).toEqual([])
  })

  test('switching boxes keeps exactly one live editor instance', async ({ page }) => {
    await page.setViewportSize(VIEWPORT)
    await openSeededHome(page)
    await page
      .getByTestId('canvas-card-surface-e_text0001')
      .dblclick({ position: { x: 40, y: 60 } })
    await expect(page.locator('.ProseMirror')).toHaveCount(1)
    await page
      .getByTestId('canvas-card-surface-e_text0002')
      .dblclick({ position: { x: 200, y: 30 } })
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute(
      'data-editing-id',
      'e_text0002',
    )
    await expect(page.locator('.ProseMirror')).toHaveCount(1)
  })
})
