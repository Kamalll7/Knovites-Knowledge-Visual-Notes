import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { createDexieWorkspaceAdapter, createWorkspaceStore } from '@/app/store'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'
import { collectDirtyFiles, createKnovitesDatabase } from '@/storage'

const PATH = 'assets/3fa9c1d2e4b5a671.webp'
const bytesOf = async (blob: Blob) => [...new Uint8Array(await blob.arrayBuffer())]

async function setup(name: string, opts: { initialReadOnly?: boolean } = {}) {
  const db = createKnovitesDatabase(name, { indexedDB: new IDBFactory(), IDBKeyRange })
  const store = createWorkspaceStore({
    storage: createDexieWorkspaceAdapter(db),
    now: () => '2026-12-02T10:00:00Z',
    ...opts,
  })
  await store.getState().hydrate()
  return { db, store }
}

describe('app/store page assets [T4.8, FR-IMG-03, FR-IMG-04, FR-IMG-05]', () => {
  it('saves, loads, and lists home and node assets; sync sees them as dirty files', async () => {
    const { db, store } = await setup('store-assets-1')
    const created = await store.getState().createNode({ title: 'Stack', parentId: null })
    expect(created.ok).toBe(true)
    const nodeId = created.ok ? created.nodeId : ''

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })
    expect(await store.getState().savePageAsset(nodeId, PATH, blob)).toEqual({ ok: true })
    expect(await store.getState().savePageAsset(VIRTUAL_ROOT_ID, PATH, blob)).toEqual({ ok: true })
    // Saving the same content again is a no-op success.
    expect(await store.getState().savePageAsset(nodeId, PATH, blob)).toEqual({ ok: true })

    expect(store.getState().tree.nodes[nodeId]!.assets).toEqual([PATH])
    expect(store.getState().rootHome.assets).toEqual([PATH])
    expect(await bytesOf((await store.getState().loadPageAsset(nodeId, PATH))!)).toEqual([1, 2, 3])
    expect(await store.getState().loadPageAsset(nodeId, 'assets/0000000000000000.png')).toBeNull()

    const dirty = await collectDirtyFiles(db)
    expect(dirty.assets.map((a) => a.path).sort()).toEqual([PATH, `stack/${PATH}`])
    db.close()
  })

  it('copies assets between pages for cross-node paste', async () => {
    const { db, store } = await setup('store-assets-2')
    const created = await store.getState().createNode({ title: 'Target', parentId: null })
    const nodeId = created.ok ? created.nodeId : ''
    await store.getState().savePageAsset(VIRTUAL_ROOT_ID, PATH, new Blob([new Uint8Array([7])]))
    expect(await store.getState().copyPageAsset(VIRTUAL_ROOT_ID, nodeId, PATH)).toEqual({
      ok: true,
    })
    expect(store.getState().tree.nodes[nodeId]!.assets).toEqual([PATH])
    expect(await bytesOf((await store.getState().loadPageAsset(nodeId, PATH))!)).toEqual([7])
    expect(
      await store.getState().copyPageAsset(nodeId, VIRTUAL_ROOT_ID, 'assets/0000000000000000.png'),
    ).toEqual({ ok: false, reason: 'not_found', message: expect.any(String) })
    db.close()
  })

  it('refuses writes on read-only tabs, unknown nodes, and invalid paths', async () => {
    const { db, store } = await setup('store-assets-3', { initialReadOnly: true })
    const blob = new Blob([new Uint8Array([1])])
    expect(await store.getState().savePageAsset(VIRTUAL_ROOT_ID, PATH, blob)).toMatchObject({
      ok: false,
      reason: 'readonly_tab',
    })
    db.close()

    const writable = await setup('store-assets-4')
    expect(
      await writable.store.getState().savePageAsset('01KN0V1TE50000000000000009', PATH, blob),
    ).toMatchObject({ ok: false, reason: 'not_found' })
    expect(
      await writable.store.getState().savePageAsset(VIRTUAL_ROOT_ID, '../canvas.json', blob),
    ).toMatchObject({ ok: false, reason: 'invalid_path' })
    writable.db.close()
  })
})
