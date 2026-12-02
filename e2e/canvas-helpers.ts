import { mkdirSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'

export const VIEWPORT = { width: 1280, height: 800 }

export interface StoredEl {
  type: 'text' | 'image'
  x: number
  y: number
  w: number
  h?: number
  z: string
  textScale?: number
  style?: { bg: string; border: string }
  content?: unknown
}

export async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

export async function capture(page: Page, dir: string, filename: string) {
  mkdirSync(dir, { recursive: true })
  await settle(page)
  await page.screenshot({ path: `${dir}/${filename}`, animations: 'disabled' })
}

export async function readRootElements(page: Page): Promise<Record<string, StoredEl>> {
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

export async function seedRootCanvas(page: Page) {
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

export async function waitSaved(page: Page, since?: Record<string, StoredEl>) {
  if (since) {
    const snapshot = JSON.stringify(since)
    await expect
      .poll(async () => JSON.stringify(await readRootElements(page)), { timeout: 5000 })
      .not.toBe(snapshot)
  }
  await expect(page.getByTestId('node-page-save-status')).toHaveAttribute('data-status', 'saved')
}

export async function center(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox()
  expect(box).not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, box: box! }
}

export async function dragBy(
  page: Page,
  testId: string,
  dx: number,
  dy: number,
  withShift = false,
) {
  const start = await center(page, testId)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  if (withShift) await page.keyboard.down('Shift')
  await page.mouse.move(start.x + dx / 2, start.y + dy / 2, { steps: 6 })
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 6 })
  await page.mouse.up()
  if (withShift) await page.keyboard.up('Shift')
}

export async function openSeededHome(page: Page) {
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  await seedRootCanvas(page)
  await page.reload()
  await expect(page.getByTestId('canvas-text-node-e_text0001')).toBeVisible()
  await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '3')
}
