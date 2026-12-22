import { beforeEach, describe, expect, it } from 'vitest'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'
import { listPendingFiles, loadSyncBase } from '@/storage'
import { gitBlobSha } from '@/sync/git-blob'
import { FakeGitHub } from '@/testing/fake-github'
import { createSyncDevice, type SyncDevice } from '@/testing/sync-device'

const E1 = 'e_aaaaaaaa'
const E2 = 'e_bbbbbbbb'
const IMAGE = 'assets/3fa9c1d2e4b5a671.webp'
const META = '{\n  "createdAt": "2026-12-01T00:00:00Z",\n  "schema": 1,\n  "title": "Knovites"\n}\n'

let github: FakeGitHub
let a: SyncDevice
let b: SyncDevice

beforeEach(async () => {
  github = new FakeGitHub()
  await github.commitFiles({ 'knovites.json': META, 'README.md': 'mine' })
  a = await createSyncDevice(github)
  b = await createSyncDevice(github)
})

async function expectClean(device: SyncDevice) {
  expect(await listPendingFiles(device.db)).toEqual([])
  const base = await loadSyncBase(device.db)
  expect(base.commitSha).toBe(github.head())
  expect(Object.fromEntries(base.files)).toEqual(Object.fromEntries(github.fileShas()))
}

describe('push [T6.5, FR-SYNC-03, E7]', () => {
  it('sends all changes of a cycle in one commit and leaves other files alone', async () => {
    const pwn = await a.add('PWN')
    await a.add('Heap', 'PWN')
    await a.write(pwn, E1, 'hello')
    await a.write(VIRTUAL_ROOT_ID, E1, 'home')
    await a.state().savePageAsset(pwn, IMAGE, new Blob([new Uint8Array([1, 2, 3])]))
    const before = github.history().length
    expect(await a.push()).toMatchObject({ status: 'done', files: 6 })
    expect(github.history()).toHaveLength(before + 1)
    expect(Object.keys(github.files()).sort()).toEqual([
      'README.md',
      'canvas.json',
      'knovites.json',
      `pwn/${IMAGE}`,
      'pwn/canvas.json',
      'pwn/heap/canvas.json',
      'pwn/heap/node.json',
      'pwn/node.json',
    ])
    expect(github.fileBytes(`pwn/${IMAGE}`)).toEqual(new Uint8Array([1, 2, 3]))
    expect(github.commit(github.head()!).message).toMatch(
      /^knovites: add 2 notes, update Home, add 1 image\n\n- canvas\.json/,
    )
    await expectClean(a)
    // Nothing left to do: no further commit.
    expect(await a.push()).toMatchObject({ status: 'done', commitSha: null })
    expect(github.history()).toHaveLength(before + 1)
  })

  it('moves a subtree by SHA, together with images and unknown files', async () => {
    const pwn = await a.add('PWN')
    await a.add('Web')
    await a.write(pwn, E1, 'hello')
    await a.state().savePageAsset(pwn, IMAGE, new Blob([new Uint8Array([1, 2, 3])]))
    await a.push()
    await github.commitFiles({ 'pwn/exploit.py': 'print()' })
    await a.pull()
    await a.state().moveNode({ nodeId: pwn, newParentId: a.idOf('Web') })
    const uploads = () => github.requests.filter((r) => r.path.endsWith('/git/blobs')).length
    const before = uploads()
    await a.push()
    expect(uploads()).toBe(before)
    const files = github.files()
    expect(Object.keys(files).filter((p) => p.startsWith('pwn/'))).toEqual([])
    expect(files['web/pwn/exploit.py']).toBe('print()')
    expect(Object.keys(files)).toContain(`web/pwn/${IMAGE}`)
    await expectClean(a)
  })

  it('deletes only what existed on GitHub', async () => {
    await a.add('PWN')
    await a.push()
    await a.add('Temp')
    await a.remove('Temp')
    await a.remove('PWN')
    expect(await a.push()).toMatchObject({ status: 'done', files: 2 })
    expect(Object.keys(github.files()).sort()).toEqual(['README.md', 'knovites.json'])
    await expectClean(a)
  })

  it('keeps edits, moves, and deletions made while pushing as pending', async () => {
    const pwn = await a.add('PWN')
    const web = await a.add('Web')
    await a.add('Gone')
    await a.write(pwn, E1, 'one')
    github.addFault({
      method: 'PATCH',
      before: async () => {
        await a.write(pwn, E1, 'two')
        await a.state().moveNode({ nodeId: web, newParentId: pwn })
        await a.remove('Gone')
      },
    })
    await a.push()
    expect((await listPendingFiles(a.db)).map((f) => `${f.change} ${f.path}`)).toEqual([
      'delete gone/canvas.json',
      'delete gone/node.json',
      'write pwn/canvas.json',
      'write pwn/web/canvas.json',
      'write pwn/web/node.json',
    ])
    await a.push()
    expect(Object.keys(github.files()).sort()).toEqual([
      'README.md',
      'knovites.json',
      'pwn/canvas.json',
      'pwn/node.json',
      'pwn/web/canvas.json',
      'pwn/web/node.json',
    ])
    expect(github.files()['pwn/canvas.json']).toContain('two')
    await expectClean(a)
  })

  it('recognizes its own commit when the answer to the ref update got lost', async () => {
    await a.add('PWN')
    const before = github.history().length
    github.addFault({ method: 'PATCH', loseResponse: true })
    expect(await a.push()).toMatchObject({ status: 'done' })
    expect(github.history()).toHaveLength(before + 1)
    await expectClean(a)
  })

  it('does not upload an image again after an interrupted push', async () => {
    const pwn = await a.add('PWN')
    await a.state().savePageAsset(pwn, IMAGE, new Blob([new Uint8Array([1, 2, 3])]))
    github.addFault({
      path: /trees$/,
      method: 'POST',
      times: 3,
      respond: { status: 502, headers: {}, body: '' },
    })
    await expect(a.push()).rejects.toMatchObject({ kind: 'server' })
    expect(await listPendingFiles(a.db)).toHaveLength(3)
    await a.push()
    expect(github.requests.filter((r) => r.path.endsWith('/git/blobs'))).toHaveLength(1)
    await expectClean(a)
  })

  it('never replaces a plain file by a folder', async () => {
    await github.commitFiles({ pwn: 'a file' })
    await a.add('PWN')
    expect(await a.push()).toMatchObject({
      status: 'done',
      notices: [
        { path: 'pwn/node.json', reason: 'path-taken' },
        { path: 'pwn/canvas.json', reason: 'path-taken' },
      ],
    })
    expect(github.files()['pwn']).toBe('a file')
  })

  it('splits a large push into several trees but still makes one commit', async () => {
    const long = 'x'.repeat(700_000)
    for (const title of ['A', 'B', 'C', 'D']) await a.write(await a.add(title), E1, long)
    const before = github.history().length
    await a.push()
    expect(github.history()).toHaveLength(before + 1)
    expect(
      github.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/git/trees')).length,
    ).toBeGreaterThan(1)
    await expectClean(a)
  })
})

describe('pull [T6.4, FR-SYNC-02, E8]', () => {
  beforeEach(async () => {
    const pwn = await a.add('PWN')
    await a.add('Heap', 'PWN')
    await a.write(pwn, E1, 'hello')
    await a.state().savePageAsset(pwn, IMAGE, new Blob([new Uint8Array([1, 2, 3])]))
    await a.push()
  })

  it('loads the tree first, and canvases and images on demand', async () => {
    await b.pull()
    expect(b.paths()).toEqual(['pwn', 'pwn/heap'])
    const blobReads = () => github.requests.filter((r) => /blobs\//.test(r.path)).length
    const before = blobReads()
    const pwn = b.idOf('PWN')
    expect(await b.texts(pwn)).toEqual(['hello'])
    const image = await b.state().loadPageAsset(pwn, IMAGE)
    expect(new Uint8Array(await image!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect(blobReads()).toBe(before + 2)
    await b.texts(pwn)
    expect(blobReads()).toBe(before + 2)
    await expectClean(b)
  })

  it('refuses to open or overwrite a page that could not be downloaded', async () => {
    await b.pull()
    github.addFault({ path: /blobs/, times: 3, respond: 'network-error' })
    const pwn = b.idOf('PWN')
    await expect(b.state().loadPageCanvas(pwn)).rejects.toThrow()
    await b.state().savePageCanvas(pwn, { schema: 2, elements: {} })
    expect(b.state().storageError).not.toBeNull()
    expect((await b.db.canvases.get(pwn))?.loaded).toBe(false)
  })

  it('fills in the remaining canvases for search in the background', async () => {
    await b.pull()
    await b.engine.loadRemainingCanvases(new AbortController().signal, () =>
      b.state().refreshCanvasIndex(),
    )
    expect(b.state().canvasTexts[b.idOf('PWN')]).toContain('hello')
  })

  it('resumes an interrupted first pull without downloading files twice', async () => {
    github.addFault({ path: /blobs\//, skip: 1, times: 3, respond: 'network-error' })
    await expect(b.pull()).rejects.toMatchObject({ kind: 'network' })
    expect(b.paths()).toEqual([])
    const reads = () => github.requests.filter((r) => /blobs\//.test(r.path)).map((r) => r.path)
    const done = await b.db.blobs.toCollection().primaryKeys()
    const before = reads().length
    await b.pull()
    expect(b.paths()).toEqual(['pwn', 'pwn/heap'])
    expect(
      reads()
        .slice(before)
        .some((path) => done.some((sha) => path.endsWith(sha))),
    ).toBe(false)
    expect(await b.db.blobs.count()).toBe(0)
  })

  it('walks folder by folder when GitHub truncates the tree', async () => {
    github.truncateTrees = true
    await b.pull()
    expect(b.paths()).toEqual(['pwn', 'pwn/heap'])
    await expectClean(b)
  })

  it('uses the ETag, so that an idle poll is free', async () => {
    await b.pull()
    await b.pull()
    const left = github.rateLimitRemaining
    expect(await b.pull()).toEqual({ status: 'unchanged' })
    expect(github.rateLimitRemaining).toBe(left)
  })

  it('waits while a deletion can still be undone', async () => {
    await b.pull()
    await b.state().deleteNode(b.idOf('Heap'))
    await github.commitFiles({ 'README.md': 'new' })
    expect(await b.pull()).toEqual({ status: 'undo-pending' })
    expect(await b.state().undoDelete()).toBe(true)
    await b.pull()
    expect(b.paths()).toEqual(['pwn', 'pwn/heap'])
  })

  it('keeps the ID, the content, and the links of a node whose file was broken by hand', async () => {
    const heap = a.idOf('Heap')
    await a.write(heap, E1, 'still here')
    await a.push()
    await b.pull()
    await github.commitFiles({ 'pwn/heap/node.json': '{ broken' })
    await b.pull()
    for (const reload of [false, true]) {
      if (reload) await b.state().hydrate()
      expect(b.state().tree.nodes[heap]).toMatchObject({ id: heap, corrupt: true })
      expect(b.state().tree.nodes[b.idOf('PWN')]?.childrenIds).toContain(heap)
      expect(await b.texts(heap)).toEqual(['still here'])
    }
  })

  it('shows an invalid file read-only and never overwrites it', async () => {
    await b.pull()
    const heap = b.idOf('Heap')
    await b.state().renameNode({ nodeId: heap, title: 'Mine' })
    await github.commitFiles({ 'pwn/heap/node.json': '{ broken' })
    await b.push()
    expect(github.files()['pwn/heap/node.json']).toBe('{ broken')
    expect(b.state().tree.nodes[heap]?.meta.title).toBe('Mine')
    // Moving it keeps the broken file as it is, and the local edits stay pending until it is fixed.
    await b.state().moveNode({ nodeId: heap, newParentId: null })
    await b.push()
    expect(github.files()['heap/node.json']).toBe('{ broken')
    expect((await listPendingFiles(b.db)).map((f) => f.path)).toEqual(['heap/node.json'])
    const original = await a.db.nodes.get(heap)
    await github.commitFiles({ 'heap/node.json': original!.rawNodeJson })
    // No valid common version exists, so the user decides instead of the app.
    expect(await b.push()).toMatchObject({ status: 'conflict' })
    await b.db.syncState.update('singleton', { pendingMerge: null })
    await b.push()
    expect(github.files()['heap/node.json']).toContain('"title": "Mine"')
    await expectClean(b)
  })
})

describe('both sides changed [T6.9, T6.10, FR-SYNC-05, FR-CNF-05]', () => {
  let pwn: string
  beforeEach(async () => {
    pwn = await a.add('PWN')
    await a.write(pwn, E1, 'one')
    await a.write(pwn, E2, 'two')
    await a.push()
    await b.pull()
    await b.texts(pwn)
  })

  it('two updates at the same moment: GitHub words the refusal differently', async () => {
    await b.write(pwn, E1, 'from b')
    await a.write(pwn, E2, 'from a')
    github.addFault({
      method: 'PATCH',
      before: async () => void (await b.push()),
      respond: { status: 422, headers: {}, body: '{"message":"Reference cannot be updated"}' },
    })
    expect(await a.push()).toMatchObject({ status: 'done', files: 1 })
    expect(github.files()['pwn/canvas.json']).toContain('from a')
    expect(github.files()['pwn/canvas.json']).toContain('from b')
  })

  it('push rejected by a concurrent commit: merges and pushes again', async () => {
    await b.write(pwn, E1, 'from b')
    await a.write(pwn, E2, 'from a')
    github.addFault({ method: 'PATCH', before: async () => void (await b.push()) })
    // The fault belongs to a's update; b's own update passes because it is used up by then.
    expect(await a.push()).toMatchObject({ status: 'done' })
    expect(await a.texts(pwn)).toEqual(['from a', 'from b'])
    await b.pull()
    expect(await b.texts(pwn)).toEqual(['from a', 'from b'])
    await expectClean(a)
  })

  it('gives up after three rejected attempts and keeps the edits', async () => {
    await a.write(pwn, E1, 'mine')
    let n = 0
    github.addFault({
      method: 'PATCH',
      times: 3,
      before: async () => void (await github.commitFiles({ 'README.md': String((n += 1)) })),
    })
    await expect(a.push()).rejects.toMatchObject({ kind: 'not-fast-forward' })
    expect((await listPendingFiles(a.db)).map((f) => f.path)).toEqual(['pwn/canvas.json'])
    await a.push()
    await expectClean(a)
  })

  it.each([
    ['mine', ['from a', 'two']],
    ['theirs', ['from b', 'two']],
    ['both', ['from a', 'from b', 'two']],
  ] as const)(
    'holds the push on a conflict until the user chooses %s',
    async (choice, expected) => {
      await b.write(pwn, E1, 'from b')
      await b.push()
      await a.write(pwn, E1, 'from a')
      const head = github.head()
      expect(await a.push()).toMatchObject({ status: 'conflict' })
      expect(github.head()).toBe(head)
      const { conflicts } = await loadSyncBase(a.db)
      expect(conflicts).toMatchObject([{ kind: 'element', elementId: E1, fields: ['content'] }])
      expect(await a.texts(pwn)).toEqual(['from a', 'two'])
      await a.state().applyConflictChoice(conflicts[0]!, choice)
      expect(await a.texts(pwn)).toEqual(expected)
      await a.db.syncState.update('singleton', { pendingMerge: null })
      await a.push()
      await b.pull()
      expect(await b.texts(pwn)).toEqual(expected)
    },
  )

  it('lets the user confirm a deletion that GitHub contradicts', async () => {
    await b.write(pwn, E1, 'from b')
    await b.push()
    await a.remove('PWN')
    expect(await a.push()).toMatchObject({ status: 'conflict' })
    expect(a.paths()).toEqual(['pwn'])
    const { conflicts } = await loadSyncBase(a.db)
    expect(conflicts).toMatchObject([{ kind: 'deleted-here', nodeId: pwn }])
    await a.state().applyConflictChoice(conflicts[0]!, 'mine')
    await a.state().finalizePendingDelete()
    await a.db.syncState.update('singleton', { pendingMerge: null })
    await a.push()
    await b.pull()
    expect(b.paths()).toEqual([])
  })

  it('takes a field from GitHub', async () => {
    await b.state().updateNodeMeta({ nodeId: pwn, status: 'mastered' })
    await b.push()
    await a.state().updateNodeMeta({ nodeId: pwn, status: 'learning' })
    await a.push()
    const { conflicts } = await loadSyncBase(a.db)
    await a.state().applyConflictChoice(conflicts[0]!, 'theirs')
    expect(a.state().tree.nodes[pwn]?.meta.status).toBe('mastered')
  })

  it('an open page with an old revision cannot overwrite the merged one', async () => {
    const page = await a.state().loadPageCanvas(pwn)
    await b.write(pwn, E1, 'from b')
    await b.push()
    await a.pull()
    expect(await a.state().savePageCanvas(pwn, page.doc, page.revision)).toMatchObject({
      ok: false,
      reason: 'stale_canvas',
    })
    expect(await a.texts(pwn)).toEqual(['from b', 'two'])
  })
})

it('computes blob SHAs that GitHub agrees with, also for special characters', async () => {
  const id = await a.add('Ünïcode 😀')
  await a.write(id, E1, 'tab\t "quotes" \u2028 日本')
  await a.push()
  for (const [path, sha] of github.fileShas()) {
    expect(await gitBlobSha(github.fileBytes(path)!)).toBe(sha)
  }
  await expectClean(a)
})
