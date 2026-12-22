import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  openSeededHome,
  readRootElements,
  waitSaved,
  type StoredEl,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t48-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const workspace = (page: Page) => page.getByTestId('canvas-workspace')
const SEEDED_ASSET = 'assets/3fa9c1d2e4b5a671.webp'
/** Classic 1×1 GIF89a. */
const TINY_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

type StoredImage = StoredEl & { asset: string; nw: number; nh: number; h: number }

/** Renders a gradient with text in the page and returns it encoded as `mime` (base64). */
async function makeImage(
  page: Page,
  width: number,
  height: number,
  color: string,
  mime = 'image/png',
): Promise<string> {
  return page.evaluate(
    async ({ width, height, color, mime }) => {
      const canvas = new OffscreenCanvas(width, height)
      const ctx = canvas.getContext('2d')!
      const gradient = ctx.createLinearGradient(0, 0, width, height)
      gradient.addColorStop(0, color)
      gradient.addColorStop(1, '#1e293b')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#ffffff'
      ctx.font = `bold ${Math.round(height / 5)}px sans-serif`
      ctx.fillText('Knovites', width * 0.08, height * 0.6)
      const blob = await canvas.convertToBlob({ type: mime, quality: 0.9 })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (const b of bytes) binary += String.fromCharCode(b)
      return btoa(binary)
    },
    { width, height, color, mime },
  )
}

async function readAsset(page: Page, path: string) {
  return page.evaluate(async (assetPath) => {
    return new Promise<{ dirty: number; size: number; basePath: string | null } | null>(
      (resolve, reject) => {
        const req = indexedDB.open('knovites-local')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const get = db.transaction('assets').objectStore('assets').get(['__root__', assetPath])
          get.onsuccess = () => {
            const rec = get.result as
              { dirty: number; blob: Uint8Array | Blob; basePath: string | null } | undefined
            db.close()
            if (!rec) return resolve(null)
            const size = rec.blob instanceof Blob ? rec.blob.size : rec.blob.byteLength
            resolve({ dirty: rec.dirty, size, basePath: rec.basePath })
          }
          get.onerror = () => reject(get.error)
        }
      },
    )
  }, path)
}

async function newImages(page: Page, before: Record<string, StoredEl>) {
  const els = await readRootElements(page)
  return Object.entries(els)
    .filter(([id, el]) => el.type === 'image' && !(id in before))
    .map(([id, el]) => ({ id, ...(el as StoredImage) }))
    .sort((a, b) => a.z.localeCompare(b.z))
}

async function expectRendered(page: Page, id: string, naturalWidth: number) {
  const node = page.getByTestId(`canvas-image-node-${id}`)
  await expect(node).toHaveAttribute('data-asset-status', 'ready')
  await expect
    .poll(() => node.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(naturalWidth)
}

test.describe('Canvas images [T4.8, FR-IMG-01..05]', () => {
  test('picker, paste, drop, validation, missing-asset Retry, undo, and reload', async ({
    page,
  }) => {
    // Playwright only intercepts file pickers while someone listens, and turning that on is not
    // awaited: a picker opened by the very next key press would be cancelled. Keep it on throughout.
    page.on('filechooser', () => {})
    const errors: string[] = []
    const foreignRequests: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http')) {
        foreignRequests.push(request.url())
      }
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
    await openSeededHome(page)

    // 1. The seeded image has no stored blob: placeholder with Retry (FR-IMG-04).
    const seeded = page.getByTestId('canvas-image-node-e_img00001')
    await expect(seeded).toHaveAttribute('data-asset-status', 'missing')
    await expect(page.getByTestId('canvas-image-retry-e_img00001')).toBeVisible()
    await capture(page, 't4.8-missing-retry-dark.png')

    // Store the blob behind the app's back, then Retry loads it.
    const seededWebp = await makeImage(page, 1600, 800, '#3b82f6', 'image/webp')
    await page.evaluate(
      async ({ b64, path }) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('knovites-local')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const db = req.result
            const tx = db.transaction('assets', 'readwrite')
            tx.objectStore('assets').put({
              nodeId: '__root__',
              path,
              basePath: path,
              blob: bytes,
              sha: 'seeded',
              dirty: 0,
              deletedAt: 0,
            })
            tx.oncomplete = () => {
              db.close()
              resolve()
            }
            tx.onerror = () => reject(tx.error)
          }
        })
      },
      { b64: seededWebp, path: SEEDED_ASSET },
    )
    await page.getByTestId('canvas-image-retry-e_img00001').click()
    await expectRendered(page, 'e_img00001', 1600)

    // 2. Picker (toolbar Image button): a 3000×2000 PNG is downscaled to 1920 px WebP (FR-IMG-03).
    let before = await readRootElements(page)
    const bigPng = Buffer.from(await makeImage(page, 3000, 2000, '#22c55e'), 'base64')
    const chooser = page.waitForEvent('filechooser')
    await page.getByTestId('canvas-tool-image').click()
    await (await chooser).setFiles({ name: 'big.png', mimeType: 'image/png', buffer: bigPng })
    await expect(workspace(page)).toHaveAttribute('data-element-count', '4')
    await waitSaved(page, before)
    const [picked] = await newImages(page, before)
    expect(picked).toMatchObject({ nw: 1920, nh: 1280, w: 480, h: 320 })
    expect(picked!.asset).toMatch(/^assets\/[0-9a-f]{16}\.webp$/)
    await expectRendered(page, picked!.id, 1920)
    const pickedAsset = await readAsset(page, picked!.asset)
    expect(pickedAsset).toMatchObject({ dirty: 1, basePath: null })
    expect(pickedAsset!.size).toBeLessThan(bigPng.length)
    await expect(workspace(page)).toHaveAttribute('data-selected-count', '1')

    // 3. Paste at the pointer (FR-IMG-01).
    before = await readRootElements(page)
    const pastePng = await makeImage(page, 640, 360, '#f97316')
    await page.mouse.move(760, 640)
    await page.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }))
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    }, pastePng)
    await expect(workspace(page)).toHaveAttribute('data-element-count', '5')
    await waitSaved(page, before)
    const [pasted] = await newImages(page, before)
    expect(pasted).toMatchObject({ nw: 640, nh: 360, w: 480, h: 270 })
    await expectRendered(page, pasted!.id, 640)
    const pastedBox = (await page.getByTestId(`canvas-image-node-${pasted!.id}`).boundingBox())!
    expect(Math.abs(pastedBox.x + pastedBox.width / 2 - 760)).toBeLessThanOrEqual(2)
    expect(Math.abs(pastedBox.y + pastedBox.height / 2 - 640)).toBeLessThanOrEqual(2)

    // 4. Drop two files: cascaded by 24 px from the drop point, one undo step (FR-IMG-02).
    before = await readRootElements(page)
    const dropA = await makeImage(page, 400, 300, '#a855f7')
    const dropTransfer = await page.evaluateHandle(
      ({ a, gif }) => {
        const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        const data = new DataTransfer()
        data.items.add(new File([toBytes(a)], 'a.png', { type: 'image/png' }))
        data.items.add(new File([toBytes(gif)], 'b.gif', { type: 'image/gif' }))
        return data
      },
      { a: dropA, gif: TINY_GIF.toString('base64') },
    )
    const dropTarget = page.getByTestId('canvas-drop-target')
    await dropTarget.dispatchEvent('dragover', { dataTransfer: dropTransfer })
    await dropTarget.dispatchEvent('drop', {
      dataTransfer: dropTransfer,
      clientX: 300,
      clientY: 650,
    })
    await expect(workspace(page)).toHaveAttribute('data-element-count', '7')
    await waitSaved(page, before)
    const [dropped1, dropped2] = await newImages(page, before)
    expect(dropped2!.x - dropped1!.x).toBe(24)
    expect(dropped2!.y - dropped1!.y).toBe(24)
    // GIFs are kept as they are (FR-IMG-03).
    expect(dropped2!.asset).toMatch(/\.gif$/)
    expect((await readAsset(page, dropped2!.asset))!.size).toBe(TINY_GIF.length)
    await expectRendered(page, dropped1!.id, 400)

    // 5. SVG is rejected with a notice, nothing is added.
    const svgChooser = page.waitForEvent('filechooser')
    await page.keyboard.press('Escape')
    await page.keyboard.press('i')
    await (
      await svgChooser
    ).setFiles({
      name: 'evil.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ),
    })
    await expect(page.getByText('SVG images are not supported.')).toBeVisible()
    await expect(workspace(page)).toHaveAttribute('data-importing', '0')
    await expect(workspace(page)).toHaveAttribute('data-element-count', '7')

    await page.mouse.click(5, VIEWPORT.height - 5)
    await page.locator('.react-flow__controls-fitview').click()
    await capture(page, 't4.8-images-dark.png')

    // 6. Undo removes the dropped pair in one step; redo brings them back.
    await page.keyboard.press('ControlOrMeta+z')
    await expect(workspace(page)).toHaveAttribute('data-element-count', '5')
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(workspace(page)).toHaveAttribute('data-element-count', '7')
    await expectRendered(page, dropped1!.id, 400)
    await waitSaved(page)

    // 7. Reload: every image comes back from IndexedDB.
    await page.reload()
    await expect(workspace(page)).toHaveAttribute('data-element-count', '7')
    for (const [id, width] of [
      ['e_img00001', 1600],
      [picked!.id, 1920],
      [pasted!.id, 640],
      [dropped1!.id, 400],
      [dropped2!.id, 1],
    ] as const) {
      await expectRendered(page, id, width)
    }
    await capture(page, 't4.8-after-reload-dark.png')

    expect(foreignRequests).toEqual([])
    expect(errors).toEqual([])
  })
})
