import type { SearchHit, SearchIndexUpdate } from '@/domain/search'

/** Where the index lives: a Web Worker, or this thread when workers are unavailable. */
export interface SearchBackend {
  update(update: SearchIndexUpdate): void
  search(query: string): Promise<readonly SearchHit[]>
  dispose(): void
}

export type SearchWorkerRequest =
  | { readonly type: 'update'; readonly update: SearchIndexUpdate }
  | { readonly type: 'search'; readonly requestId: number; readonly query: string }

export interface SearchWorkerResponse {
  readonly requestId: number
  readonly hits: readonly SearchHit[]
}

/**
 * Messages are handled in order, so a search always sees every update sent before it. `onFailure`
 * runs once if the worker cannot start or crashes; open searches reject then.
 */
export function createWorkerBackend(worker: Worker, onFailure: () => void): SearchBackend {
  const pending = new Map<
    number,
    { resolve: (hits: readonly SearchHit[]) => void; reject: (error: Error) => void }
  >()
  let nextId = 0
  let closed = false

  const close = () => {
    closed = true
    worker.terminate()
    for (const { reject } of pending.values()) reject(new Error('Search worker stopped.'))
    pending.clear()
  }
  worker.addEventListener('message', (event: MessageEvent<SearchWorkerResponse>) => {
    pending.get(event.data.requestId)?.resolve(event.data.hits)
    pending.delete(event.data.requestId)
  })
  worker.addEventListener('error', () => {
    if (closed) return
    close()
    onFailure()
  })
  const post = (message: SearchWorkerRequest) => worker.postMessage(message)

  return {
    update: (update) => post({ type: 'update', update }),
    search: (query) =>
      new Promise((resolve, reject) => {
        if (closed) return reject(new Error('Search worker stopped.'))
        nextId += 1
        pending.set(nextId, { resolve, reject })
        post({ type: 'search', requestId: nextId, query })
      }),
    dispose: close,
  }
}

/** Same index on this thread; the library is only downloaded when this is used. */
export function createInlineBackend(): SearchBackend {
  const ready = import('@/domain/search/search-index').then(({ createSearchIndex }) =>
    createSearchIndex(),
  )
  return {
    update: (update) => void ready.then((index) => index.apply(update)),
    search: (query) => ready.then((index) => index.search(query)),
    dispose: () => {},
  }
}
