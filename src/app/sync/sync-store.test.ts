// Dexie's live queries need a global IndexedDB, so this import has to come first.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSyncController,
  selectSyncStatus,
  type ConnectInput,
  type SyncEvent,
} from '@/app/sync/sync-store'
import { loadConnection, removeConnection } from '@/storage'
import { parseRepoInput } from '@/sync/connect'
import { FakeGitHub } from '@/testing/fake-github'
import { createSyncDevice } from '@/testing/sync-device'

const META = '{\n  "createdAt": "2026-12-01T00:00:00Z",\n  "schema": 1,\n  "title": "Knovites"\n}\n'
const E1 = 'e_aaaaaaaa'

const stops: Array<() => void> = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

async function setup(github: FakeGitHub, options: { connected?: boolean } = {}) {
  const device = await createSyncDevice(github)
  if (!options.connected) {
    await removeConnection(device.db)
    await device.db.syncState.clear()
  }
  const controller = createSyncController({
    db: device.db,
    workspace: device.store,
    fetch: github.fetch,
    random: () => 0,
  })
  stops.push(controller.stop)
  await controller.start('writer')
  const sync = () => controller.store.getState()
  const input = (patch: Partial<ConnectInput> = {}): ConnectInput => ({
    owner: github.owner,
    repo: github.repo,
    branch: github.defaultBranch,
    token: github.token,
    initialize: false,
    localNotes: 'add',
    ...patch,
  })
  const settled = (status: string) =>
    vi.waitFor(
      () => {
        expect(sync().running).toBeNull()
        expect(selectSyncStatus(sync())).toBe(status)
      },
      { timeout: 4000 },
    )
  return { device, controller, sync, input, settled }
}

let github: FakeGitHub
beforeEach(() => {
  github = new FakeGitHub()
})

describe('parseRepoInput [FR-ONB-02]', () => {
  it.each([
    ['me/notes', 'me', 'notes'],
    [' https://github.com/me/notes.git ', 'me', 'notes'],
    ['github.com/me/my.notes/tree/main', 'me', 'my.notes'],
    ['git@github.com:me/notes.git', 'me', 'notes'],
  ])('reads %s', (text, owner, repo) => {
    expect(parseRepoInput(text)).toEqual({ owner, repo })
  })
  it.each(['', 'notes', 'https://gitlab.com/me/notes', 'me/..', 'a b/c'])(
    'refuses "%s"',
    (text) => {
      expect(parseRepoInput(text)).toBeNull()
    },
  )
})

describe('connecting [T6.3, FR-ONB-03..07]', () => {
  it('reports the exact problem before anything is saved', async () => {
    const { sync, input, device } = await setup(github)
    const problemOf = async (patch: Partial<ConnectInput>) => {
      const { check } = await sync().checkConnection(input(patch))
      return check.status === 'problem' ? check.problem : check.status
    }
    expect(await problemOf({})).toBe('empty')
    await github.commitFiles({ 'README.md': 'x' })
    expect(await problemOf({})).toBe('foreign')
    expect(await problemOf({ token: 'wrong' })).toBe('token')
    expect(await problemOf({ repo: 'other' })).toBe('not-found')
    expect(await problemOf({ branch: 'nope' })).toBe('branch')
    await github.commitFiles({ 'knovites.json': '{"schema": 99}' })
    expect(await problemOf({})).toBe('newer-version')
    await github.commitFiles({ 'knovites.json': 'nonsense' })
    expect(await problemOf({})).toBe('invalid-meta')
    await github.commitFiles({ 'knovites.json': META })
    expect(await problemOf({ branch: '' })).toBe('ready')
    github.readOnlyToken = true
    expect(await problemOf({})).toBe('read-only')
    await github.commitFiles({ 'knovites.json': null })
    expect(await problemOf({})).toBe('read-only')
    github.canPush = false
    expect(await problemOf({})).toBe('read-only')
    expect(await loadConnection(device.db)).toBeNull()
    expect(selectSyncStatus(sync())).toBe('local-only')
  })

  it('initializes an empty repository and sends the notes that already exist', async () => {
    const { sync, input, device, settled } = await setup(github)
    await device.add('First')
    expect(await sync().connect(input({ initialize: true }))).toEqual({ ok: true })
    await settled('synced')
    expect(Object.keys(github.files()).sort()).toEqual([
      'first/canvas.json',
      'first/node.json',
      'knovites.json',
    ])
  })

  it('loads the demo and removes it on request when connecting', async () => {
    await github.commitFiles({ 'knovites.json': META, 'README.md': 'x' })
    const { sync, input, device, settled } = await setup(github)
    expect(await sync().loadDemo()).toBe(true)
    expect(device.paths().length).toBeGreaterThan(30)
    expect((await sync().checkConnection(input())).local).toMatchObject({
      demo: true,
      sameRepo: false,
    })
    await sync().connect(input({ localNotes: 'remove' }))
    await settled('synced')
    expect(sync().demo).toBe(false)
    expect(device.paths()).toEqual([])
    expect(Object.keys(github.files()).sort()).toEqual(['README.md', 'knovites.json'])
  })

  it('moves notes to another repository, but not when some were never downloaded', async () => {
    await github.commitFiles({ 'knovites.json': META })
    const { sync, input, device, settled } = await setup(github)
    const id = await device.add('PWN')
    await device.write(id, E1, 'text')
    await sync().connect(input())
    await settled('synced')
    const other = new FakeGitHub({ repo: 'second' })
    await other.commitFiles({ 'knovites.json': META })
    const second = await createSyncController({
      db: device.db,
      workspace: device.store,
      fetch: other.fetch,
    })
    stops.push(second.stop)
    await sync().disconnect({ removeNotes: false })
    await second.start('writer')
    const target = { ...input(), repo: 'second' }
    await device.db.canvases.update(id, { loaded: false })
    expect(await second.store.getState().connect(target)).toEqual({
      ok: false,
      problem: 'incomplete-notes',
    })
    await device.db.canvases.update(id, { loaded: true })
    expect(await second.store.getState().connect(target)).toEqual({ ok: true })
    await vi.waitFor(() => expect(Object.keys(other.files())).toContain('pwn/canvas.json'))
    expect(Object.keys(github.files())).toContain('pwn/canvas.json')
  })

  it('forgets the token on disconnect, and the notes only when asked', async () => {
    await github.commitFiles({ 'knovites.json': META })
    const { sync, input, device, settled } = await setup(github)
    await device.add('PWN')
    await sync().connect(input())
    await settled('synced')
    await sync().disconnect({ removeNotes: false })
    const everything = async () =>
      JSON.stringify(await Promise.all(device.db.tables.map((table) => table.toArray())))
    expect(await everything()).not.toContain(github.token)
    expect(device.paths()).toEqual(['pwn'])
    expect(selectSyncStatus(sync())).toBe('local-only')
    // The same repository again continues where it was, without a question or a new commit.
    const commits = github.history().length
    expect((await sync().checkConnection(input())).local.sameRepo).toBe(true)
    await sync().connect(input())
    await settled('synced')
    expect(github.history()).toHaveLength(commits)
    await sync().disconnect({ removeNotes: true })
    expect(device.paths()).toEqual([])
  })

  it('can stop the first import and continue later', async () => {
    const files: Record<string, string> = { 'knovites.json': META }
    const seed = await createSyncDevice(github)
    await github.commitFiles(files)
    for (let i = 0; i < 12; i += 1) await seed.add(`N${i}`)
    await seed.push()
    const { sync, input, device, settled } = await setup(github)
    github.addFault({ path: /blobs/, skip: 7, before: () => sync().cancel() })
    await sync().connect(input())
    await vi.waitFor(() => expect(sync().paused).toBe(true))
    await settled('saved-locally')
    expect(sync().importing).toBe(true)
    expect(device.paths()).toEqual([])
    await sync().syncNow()
    expect(device.paths()).toHaveLength(12)
    await settled('synced')
  })
})

describe('demo notes [FR-ONB-07]', () => {
  it('never mixes them into notes that already exist', async () => {
    const { sync, device } = await setup(github)
    await device.add('Mine')
    expect(await sync().loadDemo()).toBe(false)
    expect(device.paths()).toEqual(['mine'])
  })
})

describe('when to sync [T6.6, T6.7, FR-SYNC-01, FR-SYNC-04, FR-SYNC-06, FR-SYNC-08]', () => {
  beforeEach(async () => {
    await github.commitFiles({ 'knovites.json': META })
  })

  it('syncs by itself after a quiet moment, all edits in one commit', async () => {
    const { sync, device, settled } = await setup(github, { connected: true })
    await settled('synced')
    await sync().setAutoSyncSeconds(0.3)
    const commits = github.history().length
    const id = await device.add('PWN')
    await device.write(id, E1, 'one')
    await vi.waitFor(() => expect(selectSyncStatus(sync())).toBe('saved-locally'))
    await device.write(id, E1, 'two')
    await settled('synced')
    expect(github.history()).toHaveLength(commits + 1)
    expect(github.files()['pwn/canvas.json']).toContain('two')
  })

  it('does nothing by itself when turned off, but still on request', async () => {
    const { sync, device, settled } = await setup(github, { connected: true })
    await sync().setAutoSyncSeconds(0)
    await device.add('PWN')
    await settled('saved-locally')
    await sync().syncNow()
    await settled('synced')
  })

  it('waits offline and sends everything when back online', async () => {
    const { controller, sync, device, settled } = await setup(github, { connected: true })
    await settled('synced')
    controller.setOnline(false)
    await device.add('PWN')
    await settled('offline')
    await sync().syncNow()
    expect(Object.keys(github.files())).toEqual(['knovites.json'])
    controller.setOnline(true)
    await vi.waitFor(() => expect(Object.keys(github.files())).toContain('pwn/node.json'))
    await settled('synced')
  })

  it('stops after a rejected token and continues with a new one', async () => {
    const { sync, input, device, settled } = await setup(github, { connected: true })
    await settled('synced')
    github.token = 'renewed'
    await device.add('PWN')
    await sync().syncNow()
    await settled('error')
    expect(sync().problem).toEqual({ kind: 'auth', retryAt: null })
    expect(sync().event).toEqual({ kind: 'needs-attention', problem: 'auth' })
    expect(device.paths()).toEqual(['pwn'])
    await sync().connect(input({ token: 'renewed' }))
    await settled('synced')
    expect(Object.keys(github.files())).toContain('pwn/node.json')
  })

  it('waits until the rate limit resets', async () => {
    const { sync, device, settled } = await setup(github, { connected: true })
    await settled('synced')
    await device.add('PWN')
    const reset = Math.floor(Date.now() / 1000) + 900
    github.addFault({
      respond: {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) },
        body: '{}',
      },
    })
    await sync().syncNow()
    expect(sync().problem).toEqual({ kind: 'rate-limit', retryAt: reset * 1000 })
  })

  it('retries by itself after a temporary failure', async () => {
    const { sync, device, settled } = await setup(github, { connected: true })
    await settled('synced')
    await device.add('PWN')
    // The client itself tries a read three times.
    github.addFault({ path: /ref/, times: 3, respond: 'network-error' })
    await sync().syncNow()
    expect(sync().problem?.kind).toBe('network')
    await settled('synced')
  }, 10_000)

  it('holds everything on a conflict and sends the result after the decision', async () => {
    const { controller, sync, device, settled } = await setup(github, { connected: true })
    const { store } = controller
    const other = await createSyncDevice(github)
    const id = await device.add('PWN')
    await device.write(id, E1, 'one')
    await sync().syncNow()
    await other.pull()
    await other.write(id, E1, 'theirs')
    await other.push()
    await device.write(id, E1, 'mine')
    // Like the UI, which takes each event as soon as it appears.
    const events: SyncEvent[] = []
    const stop = store.subscribe(({ event }) => {
      if (!event) return
      events.push(event)
      store.getState().clearEvent()
    })
    const synced = sync().syncNow()
    // Never "synced" between the request and the start of the transfer.
    expect(selectSyncStatus(sync())).toBe('syncing')
    await synced
    await settled('conflict')
    expect((await sync().loadLog()).map((entry) => entry.code)).toContain('sync_conflict')
    expect(events).toEqual([{ kind: 'conflict', count: 1 }])
    stop()
    await sync().syncNow()
    expect(github.files()['pwn/canvas.json']).toContain('theirs')
    const [conflict] = sync().conflicts
    expect(await sync().resolveConflicts([{ conflict: conflict!, choice: 'both' }])).toEqual({
      ok: true,
    })
    await settled('synced')
    expect(await device.texts(id)).toEqual(['mine', 'theirs'])
    expect(github.files()['pwn/canvas.json']).toContain('mine')
  })

  it('sends a deletion once it can no longer be undone', async () => {
    const { sync, device, settled } = await setup(github, { connected: true })
    const id = await device.add('PWN')
    await sync().syncNow()
    await device.state().deleteNode(id)
    await sync().syncNow()
    expect(Object.keys(github.files())).toContain('pwn/node.json')
    await device.state().finalizePendingDelete()
    await settled('synced')
    await vi.waitFor(() => expect(Object.keys(github.files())).toEqual(['knovites.json']))
  })

  it('a read-only tab never syncs', async () => {
    const { controller, sync, input, device } = await setup(github, { connected: true })
    await controller.start('readonly')
    await device.add('PWN')
    const requests = github.requests.length
    await sync().syncNow()
    expect(github.requests).toHaveLength(requests)
    expect(await sync().connect(input())).toEqual({ ok: false, problem: 'read-only-tab' })
    await sync().disconnect({ removeNotes: true })
    expect(device.paths()).toEqual(['pwn'])
    expect(await loadConnection(device.db)).not.toBeNull()
  })

  it('keeps tokens and note text out of the log', async () => {
    const { sync, device, settled } = await setup(github, { connected: true })
    const id = await device.add('PWN')
    await device.write(id, E1, 'very private words')
    await sync().syncNow()
    await settled('synced')
    const text = JSON.stringify(await sync().loadLog())
    expect(text).toContain('sync_pushed')
    expect(text).not.toContain('private words')
    expect(text).not.toContain(github.token)
  })
})

describe('export and reset [T7.1, T7.2, FR-EXP-01, FR-SET-02]', () => {
  it('exports one zip at a time, also without a connection', async () => {
    const { sync, device } = await setup(github)
    await device.add('PWN')
    const first = sync().exportZip()
    expect(await sync().exportZip()).toBeNull()
    expect(await first).toMatchObject({ files: 3, missing: [] })
    expect(sync().exporting).toBeNull()
  })

  it('a reset leaves nothing behind, and GitHub untouched', async () => {
    await github.commitFiles({ 'knovites.json': META })
    const { sync, device, settled } = await setup(github, { connected: true })
    await device.add('PWN')
    await sync().syncNow()
    await settled('synced')
    const files = github.files()
    const commits = github.history().length
    expect(await sync().resetLocalData()).toBe(true)
    expect(sync().connection).toBeNull()
    for (const table of device.db.tables) expect(await table.count()).toBe(0)
    expect(github.files()).toEqual(files)
    expect(github.history()).toHaveLength(commits)
  })

  it('a read-only tab cannot reset', async () => {
    const { controller, sync, device } = await setup(github, { connected: true })
    await controller.start('readonly')
    expect(await sync().resetLocalData()).toBe(false)
    expect(await loadConnection(device.db)).not.toBeNull()
  })
})
