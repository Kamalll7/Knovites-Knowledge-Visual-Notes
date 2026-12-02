import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t43-screens'
const VIEWPORT = { width: 1280, height: 800 }

interface StoredEl {
  type: 'text' | 'image'
  x: number
  y: number
  w: number
  h?: number
  z: string
  textScale?: number
  style?: { bg: string; border: string }
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

async function capture(page: Page, filename: string) {
  mkdirSync(SCREENS_DIR, { recursive: true })
  await settle(page)
  await page.screenshot({ path: `${SCREENS_DIR}/${filename}`, animations: 'disabled' })
}

async function readRootElements(page: Page): Promise<Record<string, StoredEl>> {
  return page.evaluate(async () => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('knovites-local')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const getReq = db
          .transaction('canvases', 'readonly')
          .objectStore('canvases')
          .get('__root__')
        getReq.onsuccess = () => {
          db.close()
          resolve((getReq.result?.doc?.elements ?? {}) as Record<string, StoredEl>)
        }
        getReq.onerror = () => {
          db.close()
          reject(getReq.error)
        }
      }
    })
  })
}

async function seedRootCanvas(page: Page) {
  await page.evaluate(async () => {
    const para = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    })
    const doc = {
      schema: 2,
      elements: {
        e_text0001: {
          type: 'text',
          x: 40,
          y: 40,
          w: 300,
          z: 'a0',
          style: { bg: 'auto', border: 'auto' },
          content: {
            type: 'doc',
            content: [
              {
                type: 'heading',
                attrs: { level: 2 },
                content: [{ type: 'text', text: 'Stack frame' }],
              },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Drag me, resize my sides or corners.' }],
              },
            ],
          },
          updatedAt: '2026-12-02T10:00:00Z',
        },
        e_text0002: {
          type: 'text',
          x: 220,
          y: 150,
          w: 260,
          z: 'a1',
          style: { bg: 'warning', border: 'warning' },
          content: para('Overlapping amber note above the first card.'),
          updatedAt: '2026-12-02T10:00:00Z',
        },
        e_img00001: {
          type: 'image',
          x: 560,
          y: 40,
          w: 400,
          h: 200,
          z: 'a2',
          asset: 'assets/3fa9c1d2e4b5a671.webp',
          nw: 1600,
          nh: 800,
          alt: 'Stack layout diagram',
          updatedAt: '2026-12-02T10:00:00Z',
        },
      },
    }
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('knovites-local')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('canvases', 'readwrite')
        tx.objectStore('canvases').put({
          nodeId: '__root__',
          path: 'canvas.json',
          basePath: null,
          doc,
          rawJson: `${JSON.stringify(doc, null, 2)}\n`,
          baseBlobSha: null,
          dirty: 1,
          loaded: true,
          corrupt: false,
          deletedAt: 0,
        })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error)
        }
      }
    })
  })
}

async function waitSaved(page: Page, since?: Record<string, StoredEl>) {
  if (since) {
    const snapshot = JSON.stringify(since)
    await expect
      .poll(async () => JSON.stringify(await readRootElements(page)), { timeout: 5000 })
      .not.toBe(snapshot)
  }
  await expect(page.getByTestId('node-page-save-status')).toHaveAttribute('data-status', 'saved')
}

async function center(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox()
  expect(box).not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, box: box! }
}

async function dragBy(page: Page, testId: string, dx: number, dy: number, withShift = false) {
  const start = await center(page, testId)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  if (withShift) await page.keyboard.down('Shift')
  await page.mouse.move(start.x + dx / 2, start.y + dy / 2, { steps: 6 })
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 6 })
  await page.mouse.up()
  if (withShift) await page.keyboard.up('Shift')
}

async function openSeededHome(page: Page) {
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  await seedRootCanvas(page)
  await page.reload()
  await expect(page.getByTestId('canvas-text-node-e_text0001')).toBeVisible()
  await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '3')
}

test.describe('Canvas manipulation E2E [T4.3, FR-CVS-02, FR-CVS-03, FR-CVS-05]', () => {
  test('select, drag, side/corner resize, image ratio lock vs Shift, style, z-order, duplicate, copy-paste, delete, and reload persistence', async ({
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

    // Polish: canvas has content → corner toolbar visible, no empty overlay.
    await expect(page.getByTestId('canvas-toolbar')).toBeVisible()
    await expect(page.getByTestId('canvas-empty-overlay')).toHaveCount(0)

    // 1. Click selects; drag moves and persists after reload.
    await page.getByTestId('canvas-card-surface-e_text0001').click({ position: { x: 30, y: 20 } })
    await expect(page.getByTestId('canvas-selection-toolbar')).toHaveAttribute(
      'data-selected-count',
      '1',
    )
    const before = await readRootElements(page)
    await dragBy(page, 'canvas-card-surface-e_text0001', 60, 200)
    await waitSaved(page, before)
    let els = await readRootElements(page)
    expect(els.e_text0001!.x).toBeGreaterThan(before.e_text0001!.x + 20)
    expect(els.e_text0001!.y).toBeGreaterThan(before.e_text0001!.y + 80)
    const moved = { x: els.e_text0001!.x, y: els.e_text0001!.y }

    // 2. Side handle reflows width; textScale untouched.
    await expect(page.getByTestId('canvas-resize-e_text0001-right')).toBeVisible()
    await dragBy(page, 'canvas-resize-e_text0001-right', 120, 0)
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_text0001!.w).toBeGreaterThan(300)
    expect(els.e_text0001!.textScale).toBeUndefined()
    const reflowW = els.e_text0001!.w

    // 3. Corner handle scales textScale; logical w untouched.
    await dragBy(page, 'canvas-resize-e_text0001-bottom-right', 140, 60)
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_text0001!.w).toBe(reflowW)
    expect(els.e_text0001!.textScale).toBeGreaterThan(1)
    expect(els.e_text0001!.textScale).toBeLessThanOrEqual(3)
    await expect(page.getByTestId('canvas-scale-badge')).toContainText('×')

    // 4. Screenshots: selected text with handles (dark + light).
    await capture(page, 't4.3-selected-text-handles-dark.png')
    await page.getByRole('button', { name: 'Switch to light theme' }).click()
    await capture(page, 't4.3-selected-text-handles-light.png')
    await page.getByRole('button', { name: 'Switch to dark theme' }).click()

    // 5. Image: locked ratio by default, free with Shift held during the drag.
    await page.getByTestId('canvas-image-node-e_img00001').click({ position: { x: 40, y: 40 } })
    await expect(page.getByTestId('canvas-resize-e_img00001-bottom-right')).toBeVisible()
    await dragBy(page, 'canvas-resize-e_img00001-bottom-right', 80, 5)
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_img00001!.w).toBeGreaterThan(400)
    expect(els.e_img00001!.w / els.e_img00001!.h!).toBeCloseTo(2, 1)

    await dragBy(page, 'canvas-resize-e_img00001-bottom-left', 40, 90, true)
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(Math.abs(els.e_img00001!.w / els.e_img00001!.h! - 2)).toBeGreaterThan(0.2)
    await page.locator('.react-flow__controls-fitview').click()
    await capture(page, 't4.3-image-resized-dark.png')

    // 6. Style: frameless toggle + border token on the amber note.
    await page.getByTestId('canvas-card-surface-e_text0002').click({ position: { x: 20, y: 12 } })
    await page.getByTestId('canvas-style-border-trigger').click()
    await page.getByTestId('canvas-style-border-violet').click()
    await page.keyboard.press('Escape')
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_text0002!.style).toEqual({ bg: 'warning', border: 'violet' })
    await page.getByTestId('canvas-style-frame-toggle').click()
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_text0002!.style).toEqual({ bg: 'none', border: 'none' })
    await page.getByTestId('canvas-style-frame-toggle').click()
    await page.getByTestId('canvas-style-bg-trigger').click()
    await page.getByTestId('canvas-style-bg-success').click()
    await page.keyboard.press('Escape')
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(els.e_text0002!.style).toEqual({ bg: 'success', border: 'auto' })

    // 7. Z-order: send amber note to back, then bring it to front.
    await page.getByTestId('canvas-card-surface-e_text0002').click({ position: { x: 20, y: 12 } })
    await page.getByTestId('canvas-send-to-back').click()
    await waitSaved(page, els)
    els = await readRootElements(page)
    const zOf = (id: string) => els[id]!.z
    expect(zOf('e_text0002') < zOf('e_text0001')).toBe(true)
    await page.getByTestId('canvas-bring-to-front').click()
    await waitSaved(page, els)
    els = await readRootElements(page)
    expect(zOf('e_text0002') > zOf('e_img00001')).toBe(true)
    // Keep the scaled card selected for the scale/z-order screenshot.
    await page.getByTestId('canvas-card-surface-e_text0001').click({ position: { x: 20, y: 12 } })
    await capture(page, 't4.3-scaled-and-zorder-dark.png')

    // 8. Duplicate (Ctrl+D), copy-paste (Ctrl+C / Ctrl+V), delete.
    await page.getByTestId('canvas-card-surface-e_text0002').click({ position: { x: 20, y: 12 } })
    await page.keyboard.press('Control+d')
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '4')
    await page.keyboard.press('Control+c')
    await page.keyboard.press('Control+v')
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '5')
    await page.keyboard.press('Delete')
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '4')
    await waitSaved(page)

    // 9. Escape clears the selection; reload keeps everything.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('canvas-selection-toolbar')).toHaveCount(0)
    const finalEls = await readRootElements(page)
    expect(Object.keys(finalEls)).toHaveLength(4)
    await page.reload()
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '4')
    const reloaded = await readRootElements(page)
    expect(reloaded).toEqual(finalEls)
    expect(reloaded.e_text0001).toMatchObject({ w: reflowW })
    expect(reloaded.e_text0001!.x).toBeGreaterThanOrEqual(moved.x - 1)
    await expect(page.getByTestId('canvas-text-node-e_text0001')).toHaveAttribute(
      'data-text-scale',
      String(reloaded.e_text0001!.textScale),
    )

    expect(errors).toEqual([])
  })

  test('box selection selects several elements and arrow keys nudge them together', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
    await openSeededHome(page)

    const pane = await page.locator('.react-flow__pane').boundingBox()
    const card1 = await center(page, 'canvas-card-surface-e_text0001')
    const card2 = await center(page, 'canvas-card-surface-e_text0002')
    // Drag a marquee from empty space above-left of both cards to cover both partially.
    const startX = Math.max(pane!.x + 5, card1.box.x - 20)
    const startY = Math.max(pane!.y + 5, card1.box.y - 20)
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    await page.mouse.move(card2.x, card2.y, { steps: 10 })
    await page.mouse.up()
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-selected-count', '2')

    const before = await readRootElements(page)
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('ArrowDown')
    await waitSaved(page, before)
    const after = await readRootElements(page)
    for (const id of ['e_text0001', 'e_text0002']) {
      expect(after[id]!.x).toBe(before[id]!.x + 10)
      expect(after[id]!.y).toBe(before[id]!.y + 1)
    }
    expect(after.e_img00001).toEqual(before.e_img00001)
  })
})
