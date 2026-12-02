import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CanvasImageElement } from '@/domain/schema'
import {
  AssetUrlCache,
  CanvasAssetContext,
  type CanvasAssetPort,
} from '@/features/canvas/canvas-assets'
import { CanvasImageSurface } from '@/features/canvas/CanvasNodes'

const PATH = 'assets/3fa9c1d2e4b5a671.webp'

function urlApi() {
  let n = 0
  const create = vi.fn(() => `blob:test/${++n}`)
  const revoke = vi.fn()
  return { create, revoke }
}

function port(load: CanvasAssetPort['load']): CanvasAssetPort {
  return {
    load,
    save: vi.fn(async () => ({ ok: true as const })),
    copyFrom: vi.fn(async () => ({ ok: true as const })),
  }
}

const imageEl: CanvasImageElement = {
  type: 'image',
  x: 0,
  y: 0,
  w: 240,
  h: 120,
  z: 'a0',
  asset: PATH,
  nw: 1600,
  nh: 800,
  alt: 'Diagram',
  updatedAt: '2026-12-02T10:00:00Z',
}

describe('AssetUrlCache [T4.8, FR-IMG-04]', () => {
  it('loads each path once, shares the object URL, and revokes everything on dispose', async () => {
    const api = urlApi()
    const load = vi.fn(async () => new Blob([new Uint8Array([1])], { type: 'image/webp' }))
    const cache = new AssetUrlCache(port(load), api)
    expect(cache.get(PATH)).toEqual({ status: 'idle' })
    const [a, b] = await Promise.all([cache.load(PATH), cache.load(PATH)])
    expect(a).toEqual({ status: 'ready', url: 'blob:test/1' })
    expect(b).toBe(a)
    expect(load).toHaveBeenCalledTimes(1)
    expect(await cache.load(PATH)).toBe(a)
    cache.dispose()
    expect(api.revoke).toHaveBeenCalledWith('blob:test/1')
    expect(cache.get(PATH)).toEqual({ status: 'idle' })
  })

  it('reports missing and error states, retries on demand, and accepts primed blobs', async () => {
    const api = urlApi()
    const load = vi
      .fn<CanvasAssetPort['load']>()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('idb down'))
      .mockResolvedValueOnce(new Blob([new Uint8Array([2])]))
    const cache = new AssetUrlCache(port(load), api)
    const listener = vi.fn()
    const unsubscribe = cache.subscribe(listener)
    expect(await cache.load(PATH)).toEqual({ status: 'missing' })
    expect(await cache.load(PATH)).toEqual({ status: 'missing' }) // settled: no reload
    expect(await cache.load(PATH, { retry: true })).toEqual({ status: 'error' })
    expect(await cache.load(PATH, { retry: true })).toEqual({ status: 'ready', url: 'blob:test/1' })
    expect(listener).toHaveBeenCalled()
    unsubscribe()

    cache.prime('assets/0000000000000001.png', new Blob([new Uint8Array([3])]))
    expect(cache.get('assets/0000000000000001.png')).toEqual({
      status: 'ready',
      url: 'blob:test/2',
    })
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('without a port (read-only sample pages) every asset is missing', async () => {
    const cache = new AssetUrlCache(null, urlApi())
    expect(await cache.load(PATH)).toEqual({ status: 'missing' })
  })
})

describe('CanvasImageSurface [T4.8, FR-IMG-04]', () => {
  function renderWith(cache: AssetUrlCache) {
    return render(
      <CanvasAssetContext.Provider value={cache}>
        <CanvasImageSurface elementId="e_img00001" element={imageEl} />
      </CanvasAssetContext.Provider>,
    )
  }

  it('renders the stored image lazily with its alt text once loaded', async () => {
    const cache = new AssetUrlCache(
      port(async () => new Blob([new Uint8Array([1])], { type: 'image/webp' })),
      urlApi(),
    )
    renderWith(cache)
    expect(screen.getByTestId('canvas-image-node-e_img00001')).toHaveAttribute(
      'data-asset-status',
      'loading',
    )
    const img = await screen.findByRole('img', { name: 'Diagram' })
    expect(img).toHaveAttribute('src', 'blob:test/1')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('draggable', 'false')
    expect(screen.getByTestId('canvas-image-node-e_img00001')).toHaveAttribute(
      'data-asset-status',
      'ready',
    )
  })

  it('shows a placeholder with Retry when the asset is missing, and recovers on Retry', async () => {
    const load = vi
      .fn<CanvasAssetPort['load']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(new Blob([new Uint8Array([1])]))
    renderWith(new AssetUrlCache(port(load), urlApi()))
    const retry = await screen.findByTestId('canvas-image-retry-e_img00001')
    expect(screen.getByTestId('canvas-image-node-e_img00001')).toHaveAttribute(
      'data-asset-status',
      'missing',
    )
    expect(screen.queryByRole('img', { name: 'Diagram' })).not.toBeInTheDocument()
    // Retry must not start a canvas drag/selection.
    const pointer = vi.fn()
    document.addEventListener('pointerdown', pointer)
    fireEvent.pointerDown(retry)
    document.removeEventListener('pointerdown', pointer)
    expect(pointer).not.toHaveBeenCalled()
    act(() => {
      fireEvent.click(retry)
    })
    await waitFor(() =>
      expect(screen.getByRole('img', { name: 'Diagram' })).toHaveAttribute('src', 'blob:test/1'),
    )
  })

  it('shows Retry when the image bytes cannot be decoded by the browser', async () => {
    renderWith(
      new AssetUrlCache(
        port(async () => new Blob([new Uint8Array([1])])),
        urlApi(),
      ),
    )
    const img = await screen.findByRole('img', { name: 'Diagram' })
    fireEvent.error(img)
    expect(await screen.findByTestId('canvas-image-retry-e_img00001')).toBeInTheDocument()
  })
})
