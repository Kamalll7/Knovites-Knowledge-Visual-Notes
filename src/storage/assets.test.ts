import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'
import {
  copyAsset,
  createKnovitesDatabase,
  loadAssetBlob,
  putAssetIfAbsent,
  saveAsset,
} from '@/storage'

const NODE_A = '01KN0V1TE50000000000000001'
const NODE_B = '01KN0V1TE50000000000000002'
const PATH = 'assets/3fa9c1d2e4b5a671.webp'

function makeDb() {
  return createKnovitesDatabase(`assets-${Math.random()}`, {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  })
}

const bytesOf = async (blob: Blob) => [...new Uint8Array(await blob.arrayBuffer())]

describe('asset blobs in IndexedDB [T4.8, FR-IMG-03, FR-IMG-05]', () => {
  it('stores a new asset once per [nodeId+path] as a dirty, never-synced record', async () => {
    const db = makeDb()
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })
    expect(await putAssetIfAbsent(db, NODE_A, PATH, blob)).toBe('created')
    const record = await db.assets.get([NODE_A, PATH])
    expect(record).toMatchObject({
      nodeId: NODE_A,
      path: PATH,
      basePath: null,
      sha: null,
      dirty: 1,
      deletedAt: 0,
    })

    // Same image in the same node → one file; the existing record (sync state) is untouched.
    // (put, as the repository does: Dexie's update() deep-clones cross-realm typed arrays in jsdom)
    await db.assets.put({ ...record!, sha: 'abc', basePath: `x/${PATH}`, dirty: 0 })
    expect(await putAssetIfAbsent(db, NODE_A, PATH, new Blob([new Uint8Array([9])]))).toBe('exists')
    expect(await db.assets.get([NODE_A, PATH])).toMatchObject({ sha: 'abc', dirty: 0 })
    expect(await bytesOf((await loadAssetBlob(db, NODE_A, PATH))!)).toEqual([1, 2, 3])
    db.close()
  })

  it('loads blobs with the MIME type of their extension, also for byte arrays and the home root', async () => {
    const db = makeDb()
    await saveAsset(db, {
      nodeId: VIRTUAL_ROOT_ID,
      path: 'assets/7ab1c2d3e4f50987.png',
      basePath: 'assets/7ab1c2d3e4f50987.png',
      blob: new Uint8Array([137, 80, 78, 71]),
      sha: 'sha',
      dirty: 0,
      deletedAt: 0,
    })
    const loaded = await loadAssetBlob(db, VIRTUAL_ROOT_ID, 'assets/7ab1c2d3e4f50987.png')
    expect(loaded?.type).toBe('image/png')
    expect(await bytesOf(loaded!)).toEqual([137, 80, 78, 71])
    expect(await loadAssetBlob(db, NODE_A, PATH)).toBeNull()
    db.close()
  })

  it('ignores soft-deleted assets and rejects paths outside assets/', async () => {
    const db = makeDb()
    await saveAsset(db, {
      nodeId: NODE_A,
      path: PATH,
      basePath: null,
      blob: new Blob([new Uint8Array([1])]),
      sha: null,
      dirty: 1,
      deletedAt: 123,
    })
    expect(await loadAssetBlob(db, NODE_A, PATH)).toBeNull()
    await expect(putAssetIfAbsent(db, NODE_A, '../evil.png', new Blob([]))).rejects.toThrow()
    await expect(
      putAssetIfAbsent(db, NODE_A, 'assets/not-a-hash.png', new Blob([])),
    ).rejects.toThrow()
    db.close()
  })

  it('copies an asset between nodes for cross-node paste', async () => {
    const db = makeDb()
    await putAssetIfAbsent(
      db,
      NODE_A,
      PATH,
      new Blob([new Uint8Array([4, 5])], { type: 'image/webp' }),
    )
    expect(await copyAsset(db, NODE_A, NODE_B, PATH)).toBe(true)
    expect(await bytesOf((await loadAssetBlob(db, NODE_B, PATH))!)).toEqual([4, 5])
    expect(await db.assets.get([NODE_B, PATH])).toMatchObject({
      dirty: 1,
      basePath: null,
      sha: null,
    })
    // Missing source → nothing copied; same node → no-op success.
    expect(await copyAsset(db, NODE_B, NODE_A, 'assets/0000000000000000.png')).toBe(false)
    expect(await copyAsset(db, NODE_A, NODE_A, PATH)).toBe(true)
    db.close()
  })
})
