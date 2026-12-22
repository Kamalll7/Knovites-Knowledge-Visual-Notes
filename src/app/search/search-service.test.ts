import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'
import { createWorkerBackend, type SearchBackend } from '@/app/search/search-backend'
import { createSearchService } from '@/app/search/search-service'
import { createDexieWorkspaceAdapter, createWorkspaceStore } from '@/app/store'
import type { CanvasJson } from '@/domain/schema'
import type { SearchIndexUpdate } from '@/domain/search'
import { createKnovitesDatabase } from '@/storage'

const canvas = (value: string, x = 0): CanvasJson => ({
  schema: 2,
  elements: {
    e_aaaaaaa1: {
      type: 'text',
      x,
      y: 0,
      w: 320,
      z: 'a0',
      style: { bg: 'auto', border: 'auto' },
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
      },
      updatedAt: '2026-12-22T08:00:00Z',
    },
  },
})

async function setup(name: string) {
  const db = createKnovitesDatabase(name, { indexedDB: new IDBFactory(), IDBKeyRange })
  const store = createWorkspaceStore({ storage: createDexieWorkspaceAdapter(db) })
  await store.getState().hydrate()
  const create = async (title: string, parentId: string | null = null) => {
    const result = await store.getState().createNode({ title, parentId })
    if (!result.ok) throw new Error(result.message)
    return result.nodeId
  }
  return { store, create, close: () => (store.getState().dispose(), db.close()) }
}

describe('search service [FR-SRC-01, FR-SRC-03]', () => {
  it('follows create, rename, canvas edits, delete, and undo', async () => {
    const { store, create, close } = await setup('search-follow')
    const service = createSearchService(store)
    const stop = service.start()
    const find = async (query: string) => (await service.search(query)).map((hit) => hit.id)

    const heap = await create('Heap')
    const child = await create('Bins', heap)
    expect(await find('heap')).toEqual([heap])
    await store.getState().renameNode({ nodeId: heap, title: 'Allocator' })
    expect(await find('heap')).toEqual([])
    await store.getState().updateNodeMeta({ nodeId: heap, tags: ['glibc'], type: 'technique' })
    expect(await find('glibc')).toEqual([heap])
    expect(await find('technique')).toEqual([heap])

    await store.getState().savePageCanvas(child, canvas('unsorted bin attack'))
    const [hit] = await service.search('unsorted')
    expect(hit).toMatchObject({ id: child, snippet: [{ text: 'unsorted', match: true }, {}] })
    await store.getState().savePageCanvas(child, canvas('largebin'))
    expect(await find('unsorted')).toEqual([])

    await store.getState().deleteNode(heap)
    expect(await find('largebin')).toEqual([])
    await store.getState().undoDelete()
    expect(await find('largebin')).toEqual([child])
    expect(await find('home')).toEqual(['__root__'])
    stop()
    expect(await find('home')).toEqual([])
    close()
  })

  it('indexes stored canvases on start and sends only what changed afterwards', async () => {
    const { store, create, close } = await setup('search-incremental')
    const heap = await create('Heap')
    await create('Stack')
    await store.getState().savePageCanvas(heap, canvas('chunk'))
    await store.getState().hydrate()

    const updates: SearchIndexUpdate[] = []
    const backend: SearchBackend = {
      update: (update) => updates.push(update),
      search: async () => [],
      dispose: () => {},
    }
    const stop = createSearchService(store, () => backend).start()
    expect(updates).toHaveLength(1)
    expect(updates[0]!.upserts.map((d) => [d.title, d.body])).toEqual([
      ['Home', ''],
      ['Heap', 'chunk'],
      ['Stack', ''],
    ])
    // Moving a box, a status change, or map focus do not touch the index.
    await store.getState().savePageCanvas(heap, canvas('chunk', 40))
    await store.getState().updateNodeMeta({ nodeId: heap, status: 'learning' })
    store.getState().setMapFocusId(heap)
    expect(updates).toHaveLength(1)
    await store.getState().savePageCanvas(heap, canvas('chunks'))
    expect(updates[1]!.upserts.map((d) => d.id)).toEqual([heap])
    stop()
    close()
  })

  it('a search made before the notes are loaded waits for them', async () => {
    const indexedDB = new IDBFactory()
    const open = () => createKnovitesDatabase('search-early', { indexedDB, IDBKeyRange })
    const first = open()
    const seed = createWorkspaceStore({ storage: createDexieWorkspaceAdapter(first) })
    await seed.getState().hydrate()
    await seed.getState().createNode({ title: 'Heap', parentId: null })
    first.close()

    const db = open()
    const store = createWorkspaceStore({ storage: createDexieWorkspaceAdapter(db) })
    const service = createSearchService(store)
    const stop = service.start()
    const early = service.search('heap')
    void store.getState().hydrate()
    expect(await early).toHaveLength(1)
    stop()
    db.close()
  })

  it('replaces a crashed worker and still answers the running search', async () => {
    const { store, create, close } = await setup('search-crash')
    const heap = await create('Heap')
    const worker = Object.assign(new EventTarget(), {
      postMessage: vi.fn(),
      terminate: vi.fn(),
    }) as unknown as Worker
    const service = createSearchService(store, (fail) => createWorkerBackend(worker, fail))
    const stop = service.start()
    const running = service.search('heap')
    worker.dispatchEvent(new Event('error'))
    expect((await running).map((hit) => hit.id)).toEqual([heap])
    expect(worker.terminate).toHaveBeenCalled()
    expect((await service.search('heap')).map((hit) => hit.id)).toEqual([heap])
    stop()
    close()
  })
})

describe('store cross-links [FR-LNK-01, FR-LNK-03]', () => {
  it('adds, refuses duplicates and missing targets, and removes, across a reload', async () => {
    const { store, create, close } = await setup('store-links')
    const heap = await create('Heap')
    const stack = await create('Stack')
    const links = () => store.getState().tree.nodes[heap]!.meta.links
    const { addNodeLink, removeNodeLink } = store.getState()

    expect(await addNodeLink({ nodeId: heap, to: stack, label: 'vs' })).toMatchObject({ ok: true })
    expect(await addNodeLink({ nodeId: heap, to: stack })).toMatchObject({ ok: false })
    expect(await addNodeLink({ nodeId: heap, to: '01JC8ZQ4M7X2K9T5VB3N6D8RHW' })).toMatchObject({
      reason: 'not_found',
    })
    expect(await addNodeLink({ nodeId: '__root__', to: stack })).toMatchObject({
      reason: 'cannot_mutate_root',
    })
    await store.getState().hydrate()
    expect(links()).toEqual([{ to: stack, label: 'vs' }])

    await store.getState().deleteNode(stack)
    expect(await removeNodeLink({ nodeId: heap, to: stack, label: 'vs' })).toMatchObject({
      ok: true,
    })
    expect(links()).toEqual([])
    close()
  })
})
