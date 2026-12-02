import { writeFileSync, mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { VIEWPORT, capture as captureTo, seedRootCanvas, settle } from './canvas-helpers'

/**
 * FR-CVS-08 benchmark (T4.9): 300 elements (250 rich text boxes + 50 stored images), pan and zoom
 * frame times measured with requestAnimationFrame in Chromium. Headless numbers are indicative
 * (software compositor, no GPU); the CI gate is the rough 30 fps floor of testing.md §9.5 on the
 * median frame, plus deterministic culling bounds.
 */

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t49-screens'
const REPORT_PATH = process.env.KNOVITES_PERF_REPORT
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const COLS = 20
const ROWS = 15
const IMAGE_EVERY = 6 // 300 / 6 = 50 images

interface FrameStats {
  scenario: string
  samples: number
  fpsMedian: number
  /** Frames delivered per second over the whole scenario (spikes included). */
  fpsMean: number
  p95FrameMs: number
  maxFrameMs: number
  framesOver33ms: number
  maxDomNodes: number
  longTasks: number
}

/** Writes 300 elements and 50 distinct WebP assets straight into IndexedDB. */
async function seedHeavyCanvas(page: Page) {
  const assets = await page.evaluate(
    async ({ count }) => {
      const out: Array<{ path: string; b64: string }> = []
      for (let i = 0; i < count; i++) {
        const canvas = new OffscreenCanvas(640, 360)
        const ctx = canvas.getContext('2d')!
        const gradient = ctx.createLinearGradient(0, 0, 640, 360)
        gradient.addColorStop(0, `hsl(${(i * 37) % 360} 70% 55%)`)
        gradient.addColorStop(1, '#0f172a')
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, 640, 360)
        ctx.fillStyle = '#fff'
        ctx.font = 'bold 64px sans-serif'
        ctx.fillText(`Image ${i + 1}`, 40, 200)
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })
        const bytes = new Uint8Array(await blob.arrayBuffer())
        let binary = ''
        for (const b of bytes) binary += String.fromCharCode(b)
        out.push({
          path: `assets/${(0xabc0000000000000n + BigInt(i)).toString(16)}.webp`,
          b64: btoa(binary),
        })
      }
      return out
    },
    { count: (COLS * ROWS) / IMAGE_EVERY },
  )

  const t = (text: string, marks?: unknown[]) => ({
    type: 'text',
    text,
    ...(marks ? { marks } : {}),
  })
  const elements: Record<string, unknown> = {}
  let image = 0
  for (let i = 0; i < COLS * ROWS; i++) {
    const col = i % COLS
    const row = Math.floor(i / COLS)
    const id = `e_p${i.toString(36).padStart(7, '0')}`
    const base = {
      x: col * 420,
      y: row * 320,
      z: `a${String(i).padStart(4, '0')}V`,
      updatedAt: '2026-12-02T10:00:00Z',
    }
    if (i % IMAGE_EVERY === 0) {
      elements[id] = {
        ...base,
        type: 'image',
        w: 320,
        h: 180,
        asset: assets[image]!.path,
        nw: 640,
        nh: 360,
        alt: `Benchmark image ${image + 1}`,
      }
      image++
      continue
    }
    const blocks: unknown[] = [
      { type: 'heading', attrs: { level: 2 }, content: [t(`Note ${i + 1}`)] },
      {
        type: 'paragraph',
        content: [
          t('Stack frames hold '),
          t('return addresses', [{ type: 'bold' }]),
          t(' and '),
          t('saved registers', [{ type: 'textStyle', attrs: { color: 'accent' } }]),
          t('. '),
          t('Overflow', [{ type: 'highlight', attrs: { color: 'warning' } }]),
          t(' them carefully.'),
        ],
      },
      {
        type: 'bulletList',
        content: ['rbp', 'rip', 'canary'].map((item) => ({
          type: 'listItem',
          content: [{ type: 'paragraph', content: [t(item, [{ type: 'code' }])] }],
        })),
      },
    ]
    if (i % 5 === 1) {
      blocks.push({
        type: 'codeBlock',
        attrs: { language: 'c' },
        content: [t('int main(void) {\n  char buf[64];\n  gets(buf);\n}')],
      })
    }
    elements[id] = {
      ...base,
      type: 'text',
      w: 320,
      style: { bg: i % 7 === 0 ? 'accent' : 'auto', border: i % 7 === 0 ? 'accent' : 'auto' },
      content: { type: 'doc', content: blocks },
    }
  }

  await seedRootCanvas(page, { schema: 2, elements })
  await page.evaluate(async (list) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('knovites-local')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('assets', 'readwrite')
        for (const { path, b64 } of list) {
          tx.objectStore('assets').put({
            nodeId: '__root__',
            path,
            basePath: null,
            blob: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
            sha: null,
            dirty: 1,
            deletedAt: 0,
          })
        }
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
    })
  }, assets)
}

async function readZoom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const viewport = document.querySelector('.react-flow__viewport') as HTMLElement
    return new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a
  })
}

/** Ctrl+wheel (pinch zoom) around a screen point until the zoom is within 3 % of `target`. */
async function zoomTo(page: Page, target: number, x: number, y: number) {
  await page.mouse.move(x, y)
  await page.keyboard.down('Control')
  for (let i = 0; i < 200; i++) {
    const zoom = await readZoom(page)
    if (Math.abs(zoom - target) / target < 0.03) break
    const ratio = Math.abs(Math.log(target / zoom))
    const step = Math.max(2, Math.min(60, ratio * 150))
    await page.mouse.wheel(0, zoom < target ? -step : step)
    await page.waitForTimeout(16)
  }
  await page.keyboard.up('Control')
}

async function startSampling(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __perf: { frames: number[]; dom: number; longTasks: number; running: boolean }
    }
    w.__perf = { frames: [], dom: 0, longTasks: 0, running: true }
    const perf = w.__perf
    try {
      new PerformanceObserver((list) => {
        perf.longTasks += list.getEntries().length
      }).observe({ type: 'longtask' })
    } catch {
      // longtask entries are optional
    }
    let last: number | undefined
    const tick = (now: number) => {
      if (last !== undefined) perf.frames.push(now - last)
      last = now
      perf.dom = Math.max(perf.dom, document.querySelectorAll('.react-flow__node').length)
      if (perf.running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

async function stopSampling(page: Page, scenario: string): Promise<FrameStats> {
  const raw = await page.evaluate(() => {
    const perf = (
      window as unknown as {
        __perf: { frames: number[]; dom: number; longTasks: number; running: boolean }
      }
    ).__perf
    perf.running = false
    return { frames: perf.frames, dom: perf.dom, longTasks: perf.longTasks }
  })
  const sorted = [...raw.frames].sort((a, b) => a - b)
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
  const median = pick(0.5)
  return {
    scenario,
    samples: sorted.length,
    fpsMedian: Math.round((1000 / median) * 10) / 10,
    fpsMean: Math.round((sorted.length / (raw.frames.reduce((a, b) => a + b, 0) / 1000)) * 10) / 10,
    p95FrameMs: Math.round(pick(0.95) * 10) / 10,
    maxFrameMs: Math.round(sorted.at(-1)! * 10) / 10,
    framesOver33ms: sorted.filter((f) => f > 33.4).length,
    maxDomNodes: raw.dom,
    longTasks: raw.longTasks,
  }
}

test.describe('Canvas performance, 300 elements with 50 images [T4.9, FR-CVS-08]', () => {
  test.setTimeout(180_000)

  test('pan, zoom, and zoom-out-all keep frames smooth with culling', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.setViewportSize(VIEWPORT)
    await page.goto('/#/n/__root__')
    await expect(page.getByTestId('canvas-workspace')).toBeVisible()
    await seedHeavyCanvas(page)
    const loadStart = Date.now()
    await page.reload()
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '300')
    const openMs = Date.now() - loadStart
    await page.getByTestId('node-page-panel-toggle').click()
    await page.locator('.react-flow__controls-fitview').click()
    await settle(page)

    // Start at zoom 1 around the top-left cards (the page opens fitted to all 300 elements).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const fitAllDom = await page.locator('.react-flow__node').count()
    const anchor = await page.getByTestId('canvas-card-surface-e_p0000001').boundingBox()
    await zoomTo(page, 1, anchor!.x + anchor!.width / 2, anchor!.y + anchor!.height / 2)
    const pane = (await page.locator('.react-flow__pane').boundingBox())!
    const cx = pane.x + pane.width / 2
    const cy = pane.y + pane.height / 2
    await page.mouse.move(cx, cy)
    await settle(page)
    const zoomStart = await readZoom(page)
    const initialDom = await page.locator('.react-flow__node').count()
    await expect(page.locator('[data-asset-status="ready"]').first()).toBeVisible()
    await capture(page, 't4.9-zoom1-dark.png')

    const results: FrameStats[] = []

    // 1. Pan at zoom 1: continuous two-finger style scrolling into the grid and back.
    await startSampling(page)
    for (let i = 0; i < 90; i++) {
      const sign = i < 45 ? 1 : -1
      await page.mouse.wheel(40 * sign, 24 * sign)
      await page.waitForTimeout(16)
    }
    results.push(await stopSampling(page, 'pan (zoom 1)'))

    // 2. Zoom: Ctrl + wheel out and back in around the pane center.
    await startSampling(page)
    await page.keyboard.down('Control')
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, 30)
      await page.waitForTimeout(16)
    }
    const zoomOutMin = await readZoom(page)
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, -30)
      await page.waitForTimeout(16)
    }
    await page.keyboard.up('Control')
    results.push(await stopSampling(page, 'zoom out/in (Ctrl+wheel)'))

    // 3. Fit everything (all 300 elements on screen) and pan back and forth at that zoom.
    await page.locator('.react-flow__controls-fitview').click()
    await settle(page)
    const zoomFit = await readZoom(page)
    await capture(page, 't4.9-fit-all-dark.png')
    await startSampling(page)
    for (let i = 0; i < 60; i++) {
      await page.mouse.wheel(i % 2 ? 15 : -15, i % 4 < 2 ? 8 : -8)
      await page.waitForTimeout(16)
    }
    results.push(await stopSampling(page, 'pan at fit-all (300 visible)'))

    // Images still resolve after all the movement; object URLs stay one per asset.
    const readyImages = await page.locator('[data-asset-status="ready"] img').count()
    const blobUrls = await page.evaluate(
      () => new Set([...document.querySelectorAll('img')].map((img) => img.src)).size,
    )

    const report = {
      openMs,
      fitAllDom,
      zoomStart,
      initialDom,
      zoomOutMin,
      zoomFit,
      readyImages,
      blobUrls,
      results,
    }
    console.log('CANVAS_PERF', JSON.stringify(report))
    if (REPORT_PATH) {
      mkdirSync(REPORT_PATH.replace(/\/[^/]+$/, ''), { recursive: true })
      writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`)
    }

    // Deterministic bounds: culling keeps the DOM small at zoom 1; everything renders at fit-all.
    expect(initialDom).toBeLessThan(80)
    expect(zoomStart).toBeCloseTo(1, 1)
    expect(results[0]!.maxDomNodes).toBeLessThan(120)
    expect(results[0]!.maxDomNodes).toBeGreaterThan(0)
    expect(results[1]!.maxDomNodes).toBeGreaterThan(0)
    expect(results[2]!.maxDomNodes).toBe(300)
    expect(readyImages).toBeGreaterThan(0)
    expect(blobUrls).toBeLessThanOrEqual(50)
    // Rough CI floor (testing.md §9.5) on the median frame; single spikes are reported, not gated.
    for (const result of results) {
      expect(result.samples, result.scenario).toBeGreaterThan(30)
      expect(result.fpsMedian, result.scenario).toBeGreaterThanOrEqual(30)
    }
    expect(errors).toEqual([])
  })
})
