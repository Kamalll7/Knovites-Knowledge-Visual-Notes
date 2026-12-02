import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react'

export type CanvasAssetResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string }

/**
 * Asset access for one canvas page, provided by the app layer (storage stays out of features).
 * Paths are relative to the page folder: `assets/<hash16>.<ext>`.
 */
export interface CanvasAssetPort {
  readonly load: (path: string) => Promise<Blob | null>
  readonly save: (path: string, blob: Blob) => Promise<CanvasAssetResult>
  /** Copies an asset of another page into this one (cross-node paste). */
  readonly copyFrom: (sourceNodeId: string, path: string) => Promise<CanvasAssetResult>
}

export type AssetState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly url: string }
  | { readonly status: 'missing' }
  | { readonly status: 'error' }

export interface ObjectUrlApi {
  readonly create: (blob: Blob) => string
  readonly revoke: (url: string) => void
}

const IDLE: AssetState = { status: 'idle' }
const LOADING: AssetState = { status: 'loading' }
const MISSING: AssetState = { status: 'missing' }
const ERROR: AssetState = { status: 'error' }

const BROWSER_URLS: ObjectUrlApi = {
  create: (blob) => URL.createObjectURL(blob),
  revoke: (url) => URL.revokeObjectURL(url),
}

/**
 * Per-page object-URL cache (`FR-IMG-04`): each asset is read from IndexedDB once and shared by
 * every node showing it; URLs are revoked when the page closes. Culling unmounts off-screen
 * nodes, so loading starts only when an image enters the viewport.
 */
export class AssetUrlCache {
  private readonly states = new Map<string, AssetState>()
  private readonly pending = new Map<string, Promise<AssetState>>()
  private readonly listeners = new Set<() => void>()
  private generation = 0
  private readonly port: CanvasAssetPort | null
  private readonly urls: ObjectUrlApi

  constructor(port: CanvasAssetPort | null, urls: ObjectUrlApi = BROWSER_URLS) {
    this.port = port
    this.urls = urls
  }

  get = (path: string): AssetState => this.states.get(path) ?? IDLE

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Loads once; settled states are kept until `retry` is requested. */
  load(path: string, options: { readonly retry?: boolean } = {}): Promise<AssetState> {
    const inflight = this.pending.get(path)
    if (inflight) return inflight
    const current = this.get(path)
    if (current.status !== 'idle' && !(options.retry && current.status !== 'ready')) {
      return Promise.resolve(current)
    }
    const generation = this.generation
    this.set(path, LOADING)
    const port = this.port
    const promise = (async (): Promise<AssetState> => {
      try {
        const blob = port ? await port.load(path) : null
        return blob ? { status: 'ready', url: this.urls.create(blob) } : MISSING
      } catch {
        return ERROR
      }
    })().then((state) => {
      this.pending.delete(path)
      if (generation !== this.generation) {
        if (state.status === 'ready') this.urls.revoke(state.url)
        return this.get(path)
      }
      this.set(path, state)
      return state
    })
    this.pending.set(path, promise)
    return promise
  }

  /** Uses bytes already in memory (a fresh import) instead of reading them back. */
  prime(path: string, blob: Blob): void {
    this.set(path, { status: 'ready', url: this.urls.create(blob) })
  }

  /** The browser could not decode the bytes: show the Retry placeholder. */
  markBroken(path: string): void {
    this.set(path, ERROR)
  }

  /** Revokes every URL; the cache stays usable (React may re-run effects). */
  dispose(): void {
    this.generation += 1
    for (const state of this.states.values()) {
      if (state.status === 'ready') this.urls.revoke(state.url)
    }
    this.states.clear()
    this.pending.clear()
    this.emit()
  }

  private set(path: string, state: AssetState): void {
    const previous = this.states.get(path)
    if (previous?.status === 'ready' && (state.status !== 'ready' || state.url !== previous.url)) {
      this.urls.revoke(previous.url)
    }
    this.states.set(path, state)
    this.emit()
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

/** Default for pages without asset access (e.g. the read-only sample): everything is missing. */
export const CanvasAssetContext = createContext<AssetUrlCache>(new AssetUrlCache(null))

export function useCanvasAsset(path: string): {
  readonly state: AssetState
  readonly retry: () => void
  readonly markBroken: () => void
} {
  const cache = useContext(CanvasAssetContext)
  const state = useSyncExternalStore(cache.subscribe, () => cache.get(path))
  useEffect(() => {
    void cache.load(path)
  }, [cache, path])
  const retry = useCallback(() => void cache.load(path, { retry: true }), [cache, path])
  const markBroken = useCallback(() => cache.markBroken(path), [cache, path])
  return { state, retry, markBroken }
}
