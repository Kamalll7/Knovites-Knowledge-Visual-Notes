import { mkdirSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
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

export async function seedRootCanvas(page: Page, customDoc?: unknown) {
  await page.evaluate(async (custom) => {
    const para = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    })
    const defaultDoc = {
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
    const doc = custom ?? defaultDoc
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
  }, customDoc)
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

/** Decodes an 8-bit RGB/RGBA, non-interlaced PNG (Playwright screenshots) into raw pixel rows. */
function decodePng(png: Buffer): {
  width: number
  height: number
  bpp: number
  rows: Uint8Array[]
} {
  let offset = 8
  let width = 0
  let height = 0
  let bpp = 4
  const idat: Buffer[] = []
  while (offset < png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    const data = png.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bpp = data[9] === 6 ? 4 : 3
    } else if (type === 'IDAT') {
      idat.push(data)
    }
    offset += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const rows: Uint8Array[] = []
  let prev = new Uint8Array(stride)
  let pos = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++]!
    const line = new Uint8Array(raw.subarray(pos, pos + stride))
    pos += stride
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp]! : 0
      const b = prev[x]!
      const c = x >= bpp ? prev[x - bpp]! : 0
      let add = 0
      if (filter === 1) add = a
      else if (filter === 2) add = b
      else if (filter === 3) add = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[x] = (line[x]! + add) & 255
    }
    rows.push(line)
    prev = line
  }
  return { width, height, bpp, rows }
}

/**
 * Pixel comparison of two same-size screenshots: `differing` counts pixels with any RGB change,
 * `beyondTolerance` those where a channel differs by more than `tolerance` colour units.
 */
export function comparePngs(
  a: Buffer,
  b: Buffer,
  tolerance: number,
): { sameSize: boolean; differing: number; beyondTolerance: number; maxDelta: number } {
  const pa = decodePng(a)
  const pb = decodePng(b)
  if (pa.width !== pb.width || pa.height !== pb.height) {
    return { sameSize: false, differing: -1, beyondTolerance: -1, maxDelta: 255 }
  }
  let differing = 0
  let beyondTolerance = 0
  let maxDelta = 0
  for (let y = 0; y < pa.height; y++) {
    for (let x = 0; x < pa.width; x++) {
      let delta = 0
      for (let ch = 0; ch < 3; ch++) {
        delta = Math.max(
          delta,
          Math.abs(pa.rows[y]![x * pa.bpp + ch]! - pb.rows[y]![x * pb.bpp + ch]!),
        )
      }
      if (delta > 0) differing++
      if (delta > tolerance) beyondTolerance++
      maxDelta = Math.max(maxDelta, delta)
    }
  }
  return { sameSize: true, differing, beyondTolerance, maxDelta }
}
