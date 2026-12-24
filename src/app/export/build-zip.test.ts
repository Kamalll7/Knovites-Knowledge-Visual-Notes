// Dexie's live queries need a global IndexedDB, so this import has to come first.
import 'fake-indexeddb/auto'
import { strFromU8, unzipSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildExportZip, type ExportResult } from '@/app/export/build-zip'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'
import { removeConnection } from '@/storage'
import { GitHubError } from '@/sync/github-client'
import { FakeGitHub } from '@/testing/fake-github'
import { createSyncDevice, type SyncDevice } from '@/testing/sync-device'

const E1 = 'e_aaaaaaaa'
const IMAGE = 'assets/3fa9c1d2e4b5a671.webp'
const META = '{\n  "createdAt": "2026-12-01T00:00:00Z",\n  "schema": 1,\n  "title": "Knovites"\n}\n'
const NOW = new Date('2026-12-23T08:00:00Z')

let github: FakeGitHub
let a: SyncDevice

beforeEach(async () => {
  github = new FakeGitHub()
  await github.commitFiles({ 'knovites.json': META, 'README.md': 'mine' })
  a = await createSyncDevice(github)
  const pwn = await a.add('PWN')
  await a.add('Heap', 'PWN')
  await a.write(pwn, E1, 'hello ✓')
  await a.write(VIRTUAL_ROOT_ID, E1, 'home')
  await a.state().savePageAsset(pwn, IMAGE, new Blob([new Uint8Array([0, 200, 255])]))
  await a.push()
  await github.commitFiles({ 'pwn/exploit.py': 'print()', 'tools/run.sh': 'ls' })
  await a.pull()
})

const exportFrom = (device: SyncDevice, online = true) =>
  buildExportZip({
    db: device.db,
    now: NOW,
    download: online ? (sha) => device.engine.downloadFile(sha) : null,
  })

async function unzip({ blob }: ExportResult): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()))
}
/** Plain numbers, because the arrays come from different realms in the test environment. */
const numbers = (bytes: Uint8Array | null | undefined) => (bytes ? Array.from(bytes) : bytes)
const texts = (files: Record<string, Uint8Array>) =>
  Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, strFromU8(bytes)]))

describe('buildExportZip [T7.1, FR-EXP-01, E12]', () => {
  it('has exactly the files of the repository, also those the app does not know', async () => {
    const result = await exportFrom(a)
    expect(result.missing).toEqual([])
    const files = await unzip(result)
    expect(Object.keys(files).sort()).toEqual(Object.keys(github.files()).sort())
    for (const path of Object.keys(files)) {
      expect(numbers(files[path])).toEqual(numbers(github.fileBytes(path)))
    }
    expect(result.files).toBe(Object.keys(files).length)
  })

  it('downloads what this device has not opened yet, without storing it', async () => {
    const b = await createSyncDevice(github)
    await b.pull()
    const files = await unzip(await exportFrom(b))
    for (const path of Object.keys(github.files())) {
      expect(numbers(files[path])).toEqual(numbers(github.fileBytes(path)))
    }
    expect((await b.db.canvases.toArray()).every((canvas) => !canvas.loaded)).toBe(true)
  })

  it('contains edits that are not on GitHub yet, at their new places', async () => {
    await a.add('Web')
    await a.write(a.idOf('PWN'), E1, 'edited')
    await a.state().moveNode({ nodeId: a.idOf('PWN'), newParentId: a.idOf('Web') })
    const files = texts(await unzip(await exportFrom(a)))
    expect(files['web/pwn/canvas.json']).toContain('edited')
    expect(files['web/pwn/exploit.py']).toBe('print()')
    expect(files['web/pwn/heap/node.json']).toBeDefined()
    expect(Object.keys(files).filter((path) => path.startsWith('pwn/'))).toEqual([])
  })

  it('leaves out a note that was just deleted', async () => {
    await a.state().deleteNode(a.idOf('Heap'))
    const files = await unzip(await exportFrom(a))
    expect(Object.keys(files)).toContain('pwn/node.json')
    expect(Object.keys(files).some((path) => path.startsWith('pwn/heap'))).toBe(false)
  })

  it('keeps an unreadable file as it is', async () => {
    await github.commitFiles({ 'pwn/heap/node.json': '{ broken' })
    await a.pull()
    expect(texts(await unzip(await exportFrom(a)))['pwn/heap/node.json']).toBe('{ broken')
  })

  it('without a connection it names what it could not include', async () => {
    const b = await createSyncDevice(github)
    await b.pull()
    await removeConnection(b.db)
    const result = await exportFrom(b, false)
    const files = texts(await unzip(result))
    expect([...result.missing].sort()).toEqual([
      'README.md',
      'canvas.json',
      `pwn/${IMAGE}`,
      'pwn/canvas.json',
      'pwn/exploit.py',
      'pwn/heap/canvas.json',
      'tools/run.sh',
    ])
    expect(files['pwn/node.json']).toContain('"title": "PWN"')
    // Without it the folder could not be used as a knowledge repository.
    expect(JSON.parse(files['knovites.json']!)).toMatchObject({ schema: 1, title: 'Knovites' })
  })

  it('stops asking GitHub after a failure that would repeat', async () => {
    const b = await createSyncDevice(github)
    await b.pull()
    let calls = 0
    const result = await buildExportZip({
      db: b.db,
      now: NOW,
      download: async () => {
        calls += 1
        throw new Error('offline')
      },
    })
    expect(calls).toBeLessThanOrEqual(6)
    expect(result.missing.length).toBeGreaterThan(calls - 1)
  })

  it('a single file that is gone from GitHub does not cost the others', async () => {
    const b = await createSyncDevice(github)
    await b.pull()
    const lost = github.fileShas().get('README.md')
    const result = await buildExportZip({
      db: b.db,
      now: NOW,
      download: async (sha) => {
        if (sha === lost) throw new GitHubError('not-found', 'Not Found', 404)
        return b.engine.downloadFile(sha)
      },
    })
    expect(result.missing).toEqual(['README.md'])
  })

  it('works for notes that never had a repository', async () => {
    const local = await createSyncDevice(new FakeGitHub())
    await local.add('Only here')
    const files = texts(await unzip(await exportFrom(local, false)))
    expect(Object.keys(files).sort()).toEqual([
      'knovites.json',
      'only-here/canvas.json',
      'only-here/node.json',
    ])
    expect(JSON.parse(files['knovites.json']!).createdAt).toBe('2026-12-23T08:00:00Z')
  })
})
