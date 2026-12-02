import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  dragBy,
  openSeededHome,
  readRootElements,
  waitSaved,
  type StoredEl,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t47-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const workspace = (page: Page) => page.getByTestId('canvas-workspace')

/** Geometry + style + content of every element, without timestamps. */
function shape(els: Record<string, StoredEl>) {
  return Object.fromEntries(
    Object.entries(els)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, el]) => [
        id,
        Object.fromEntries(Object.entries(el).filter(([key]) => key !== 'updatedAt')),
      ]),
  )
}

/** Stored document equals `expected` and no save is pending (`saved`, or `idle` after a reload). */
async function expectStored(page: Page, expected: Record<string, StoredEl>) {
  await expect
    .poll(async () => JSON.stringify(shape(await readRootElements(page))), { timeout: 5000 })
    .toBe(JSON.stringify(shape(expected)))
  await expect(page.getByTestId('node-page-save-status')).toHaveAttribute(
    'data-status',
    /^(saved|idle)$/,
  )
}

test.describe('Canvas undo/redo [T4.7, FR-CVS-06]', () => {
  test('each gesture is one step, an edit session is one step, ProseMirror owns Ctrl+Z while editing, history is not persisted', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
    await openSeededHome(page)

    const initial = await readRootElements(page)
    const snapshots: Array<Record<string, StoredEl>> = [initial]

    // 1. Drag (a whole gesture, many pointer moves) = one step.
    await page.getByTestId('canvas-card-surface-e_text0001').click({ position: { x: 30, y: 20 } })
    await dragBy(page, 'canvas-card-surface-e_text0001', 60, 200)
    await waitSaved(page, snapshots.at(-1))
    snapshots.push(await readRootElements(page))

    // 2. Side resize gesture = one step.
    await dragBy(page, 'canvas-resize-e_text0001-right', 120, 0)
    await waitSaved(page, snapshots.at(-1))
    snapshots.push(await readRootElements(page))

    // 3. Style change.
    await page.getByTestId('canvas-style-frame-toggle').click()
    await waitSaved(page, snapshots.at(-1))
    snapshots.push(await readRootElements(page))

    // 4. Copy + paste (creates one element).
    await page.keyboard.press('ControlOrMeta+c')
    await page.keyboard.press('ControlOrMeta+v')
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await waitSaved(page, snapshots.at(-1))
    snapshots.push(await readRootElements(page))

    // 5. Edit session: several typed characters, Ctrl+Z inside the editor undoes only typing.
    await page
      .getByTestId('canvas-card-surface-e_text0002')
      .dblclick({ position: { x: 12, y: 12 } })
    await expect(workspace(page)).toHaveAttribute('data-editing-id', 'e_text0002')
    await page.keyboard.press('End')
    await page.keyboard.type(' ABC')
    await page.keyboard.type(' XYZ')
    const editor = page.getByTestId('canvas-editor-e_text0002')
    await expect(editor).toContainText('ABC XYZ')
    await page.keyboard.press('ControlOrMeta+z')
    // ProseMirror groups the burst; whatever it undoes, the canvas (other boxes) is untouched.
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await expect(workspace(page)).toHaveAttribute('data-editing-id', 'e_text0002')
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(editor).toContainText('ABC XYZ')
    await page.keyboard.press('Escape')
    await expect(workspace(page)).not.toHaveAttribute('data-editing-id')
    await waitSaved(page, snapshots.at(-1))
    snapshots.push(await readRootElements(page))
    expect(JSON.stringify(snapshots.at(-1)!.e_text0002!.content)).toContain('ABC XYZ')
    await capture(page, 't4.7-before-undo-dark.png')

    // 6. Delete.
    await page.getByTestId('canvas-card-surface-e_text0002').click({ position: { x: 12, y: 12 } })
    await page.keyboard.press('Delete')
    await expect(workspace(page)).toHaveAttribute('data-element-count', '3')
    await waitSaved(page, snapshots.at(-1))
    snapshots.push(await readRootElements(page))

    // Undo every step, one key press each, back to the seeded document.
    await page.mouse.click(5, VIEWPORT.height - 5)
    for (let i = snapshots.length - 2; i >= 0; i--) {
      await page.keyboard.press('ControlOrMeta+z')
      await expectStored(page, snapshots[i]!)
    }
    await expect(workspace(page)).toHaveAttribute('data-element-count', '3')
    await capture(page, 't4.7-undone-all-dark.png')

    // Nothing left to undo: the document stays as it is.
    await page.keyboard.press('ControlOrMeta+z')
    await expectStored(page, initial)

    // Redo everything.
    for (let i = 1; i < snapshots.length; i++) {
      await page.keyboard.press('ControlOrMeta+Shift+z')
      await expectStored(page, snapshots[i]!)
    }

    // Undo the delete again so the edited box is visible, then reload: history is not persisted.
    await page.keyboard.press('ControlOrMeta+z')
    await expectStored(page, snapshots.at(-2)!)
    await page.reload()
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await page.mouse.click(5, VIEWPORT.height - 5)
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expectStored(page, snapshots.at(-2)!)
    await capture(page, 't4.7-after-reload-dark.png')

    expect(errors).toEqual([])
  })
})
