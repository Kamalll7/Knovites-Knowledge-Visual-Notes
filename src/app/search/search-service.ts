import {
  createInlineBackend,
  createWorkerBackend,
  type SearchBackend,
} from '@/app/search/search-backend'
import type { WorkspaceStoreApi, WorkspaceStoreState } from '@/app/store'
import type { SearchDocument, SearchHit } from '@/domain/search'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'

export interface SearchService {
  /** Keeps the index in step with the store until the returned function is called. */
  start(): () => void
  search(query: string): Promise<readonly SearchHit[]>
}

export type SearchBackendFactory = (onFailure: () => void) => SearchBackend

const createDefaultBackend: SearchBackendFactory = (onFailure) => {
  if (typeof Worker === 'undefined') return createInlineBackend()
  try {
    const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' })
    return createWorkerBackend(worker, onFailure)
  } catch {
    return createInlineBackend()
  }
}

type IndexedState = Pick<WorkspaceStoreState, 'tree' | 'rootHome' | 'canvasTexts'>

function collectDocuments({ tree, rootHome, canvasTexts }: IndexedState): SearchDocument[] {
  const documents: SearchDocument[] = [
    {
      id: VIRTUAL_ROOT_ID,
      title: rootHome.title,
      tags: [],
      type: '',
      body: canvasTexts[VIRTUAL_ROOT_ID] ?? '',
    },
  ]
  for (const node of Object.values(tree.nodes)) {
    documents.push({
      id: node.id,
      title: node.meta.title || node.slug,
      tags: node.meta.tags,
      type: node.meta.type,
      body: canvasTexts[node.id] ?? '',
    })
  }
  return documents
}

const isSame = (a: SearchDocument, b: SearchDocument) =>
  a.title === b.title &&
  a.type === b.type &&
  a.body === b.body &&
  (a.tags === b.tags || a.tags.join(' ') === b.tags.join(' '))

/**
 * Search over the workspace (`FR-SRC-01`, `FR-SRC-03`). The store is the only source: after each
 * change just the nodes that differ from what the index holds are sent, so edits, deletes, undo, and
 * a later pull all go the same way.
 */
export function createSearchService(
  store: WorkspaceStoreApi,
  createBackend: SearchBackendFactory = createDefaultBackend,
): SearchService {
  let backend: SearchBackend | null = null
  let indexed = new Map<string, SearchDocument>()
  let last: IndexedState | null = null

  const sync = () => {
    const state = store.getState()
    if (!backend || !state.hydrated) return
    if (
      last?.tree === state.tree &&
      last.rootHome === state.rootHome &&
      last.canvasTexts === state.canvasTexts
    ) {
      return
    }
    last = state
    const next = new Map(collectDocuments(state).map((doc) => [doc.id, doc]))
    const upserts = [...next.values()].filter((doc) => {
      const known = indexed.get(doc.id)
      return !known || !isSame(known, doc)
    })
    const removes = [...indexed.keys()].filter((id) => !next.has(id))
    indexed = next
    if (upserts.length > 0 || removes.length > 0) backend.update({ upserts, removes })
  }

  const swapBackend = (next: SearchBackend | null) => {
    backend = next
    indexed = new Map()
    last = null
    sync()
  }

  /** Right after a reload a query can come before the notes are read: wait for them. */
  const whenHydrated = () =>
    new Promise<void>((resolve) => {
      if (store.getState().hydrated) return resolve()
      const unsubscribe = store.subscribe((state) => {
        if (!state.hydrated) return
        unsubscribe()
        resolve()
      })
    })

  return {
    start() {
      // A worker that fails is replaced by an index on this thread, filled from the store again.
      swapBackend(createBackend(() => swapBackend(createInlineBackend())))
      const unsubscribe = store.subscribe(sync)
      return () => {
        unsubscribe()
        const old = backend
        swapBackend(null)
        old?.dispose()
      }
    },
    async search(query) {
      if (query.trim().length === 0) return []
      await whenHydrated()
      sync()
      const used = backend
      if (!used) return []
      try {
        return await used.search(query)
      } catch (error) {
        // The worker died mid-search: ask its replacement once.
        const replacement = backend as SearchBackend | null
        if (replacement === null) return []
        if (replacement === used) throw error
        return replacement.search(query)
      }
    },
  }
}
