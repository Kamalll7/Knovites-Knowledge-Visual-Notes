import { describe, expect, it } from 'vitest'
import type { CanvasJson, NodeJson } from '@/domain/schema'
import { serializeCanvasJson, serializeNodeJson } from '@/domain/serialize'
import type { LocalNode, LocalSnapshot } from '@/domain/merge/local-snapshot'
import { mergeWorkspace, type MergedWorkspace } from '@/domain/merge/merge-workspace'

const id = (n: number) => `01JC8ZQ4M7X2K9T5VB3N6D8R${String(n).padStart(2, '0')}`
const [PWN, HEAP, WEB, ROP, NEW] = [1, 2, 3, 4, 5].map(id) as [
  string,
  string,
  string,
  string,
  string,
]

const meta = (nodeId: string, title: string, patch: Partial<NodeJson> = {}): NodeJson => ({
  schema: 1,
  id: nodeId,
  title,
  type: 'concept',
  status: 'none',
  tags: [],
  order: 'a0',
  color: null,
  links: [],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...patch,
})
const file = (nodeId: string, title: string, patch?: Partial<NodeJson>) =>
  serializeNodeJson(meta(nodeId, title, patch))
const canvas = (...texts: string[]): CanvasJson => ({
  schema: 2,
  elements: Object.fromEntries(
    texts.map((value, i) => [
      `e_0000000${i}`,
      {
        type: 'text',
        x: 0,
        y: 0,
        w: 1,
        z: 'a0',
        style: { bg: 'auto', border: 'auto' },
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
        },
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ]),
  ),
})

/** A repository as path to text. The text doubles as its own SHA, which keeps failures readable. */
type Repo = Record<string, string>
const shas = (repo: Repo) => new Map(Object.entries(repo))

const EMPTY: LocalSnapshot = {
  nodes: [],
  canvases: [],
  assets: [],
  pendingDeletes: new Set(),
  rootExtraFiles: [],
}

function pull(local: LocalSnapshot, base: Repo, remote: Repo): MergedWorkspace {
  const result = mergeWorkspace({
    local,
    base: shas(base),
    remote: shas(remote),
    readText: (sha) => sha,
  })
  if (result.status !== 'merged') throw new Error('unexpected missing blobs')
  return result.workspace
}

/** Local state right after a clean sync, with every canvas downloaded. */
function synced(repo: Repo): LocalSnapshot {
  const w = pull(EMPTY, {}, repo)
  return {
    ...w,
    canvases: w.canvases.map((c) => ({ ...c, raw: c.baseSha!, loaded: true })),
    pendingDeletes: new Set(),
  }
}

const edit = (
  local: LocalSnapshot,
  nodeId: string,
  patch: (node: LocalNode) => Partial<LocalNode>,
): LocalSnapshot => ({
  ...local,
  nodes: local.nodes.map((n) => {
    if (n.id !== nodeId) return n
    const next = { ...n, ...patch(n), dirty: true }
    return { ...next, raw: serializeNodeJson(next.meta) }
  }),
})
const remove = (local: LocalSnapshot, ...folders: string[]): LocalSnapshot => ({
  ...local,
  nodes: local.nodes.filter((n) => !folders.includes(n.path)),
  canvases: local.canvases.filter((c) => !folders.includes(c.path)),
  pendingDeletes: new Set([...local.pendingDeletes, ...folders.map((f) => `${f}/node.json`)]),
})
const view = (w: MergedWorkspace) =>
  Object.fromEntries(w.nodes.map((n) => [n.path, `${n.id}${n.dirty ? ' dirty' : ''}`]))
const without = (repo: Repo, ...paths: string[]): Repo =>
  Object.fromEntries(Object.entries(repo).filter(([path]) => !paths.includes(path)))
const kinds = (w: MergedWorkspace) => w.conflicts.map((c) => c.id)

const REPO: Repo = {
  'knovites.json': '{}',
  'README.md': 'mine',
  'pwn/node.json': file(PWN, 'PWN'),
  'pwn/canvas.json': serializeCanvasJson(canvas('one', 'two')),
  'pwn/exploit.py': 'print()',
  'pwn/assets/3fa9c1d2e4b5a671.webp': 'image',
  'pwn/heap/node.json': file(HEAP, 'Heap'),
  'web/node.json': file(WEB, 'Web'),
}

describe('mergeWorkspace: first pull [T6.4, FR-SYNC-02]', () => {
  it('asks for node files first and leaves canvases and images for later', () => {
    const result = mergeWorkspace({
      local: EMPTY,
      base: new Map(),
      remote: shas(REPO),
      readText: () => undefined,
    })
    expect(result).toEqual({
      status: 'missing',
      shas: [REPO['pwn/node.json'], REPO['pwn/heap/node.json'], REPO['web/node.json']],
    })
  })

  it('builds the tree with everything clean and unknown files listed', () => {
    const w = pull(EMPTY, {}, REPO)
    expect(view(w)).toEqual({ pwn: PWN, 'pwn/heap': HEAP, web: WEB })
    expect(w.nodes.find((n) => n.id === HEAP)?.parentId).toBe(PWN)
    expect(w.nodes.find((n) => n.id === PWN)?.extraFiles).toEqual(['exploit.py'])
    expect(w.canvases).toMatchObject([{ nodeId: PWN, loaded: false, dirty: false }])
    expect(w.assets).toMatchObject([{ nodeId: PWN, hasBytes: false, dirty: false }])
    expect(w.rootExtraFiles).toEqual(['README.md'])
  })

  it('keeps notes made before connecting, stepping aside for a folder that exists', () => {
    const local = synced({ 'pwn/node.json': file(NEW, 'My PWN') })
    const offline = {
      ...local,
      nodes: local.nodes.map((n) => ({ ...n, basePath: null, baseSha: null, dirty: true })),
    }
    const w = pull(offline, {}, REPO)
    expect(view(w)).toMatchObject({ pwn: PWN, 'pwn-2': `${NEW} dirty` })
    expect(w.conflicts).toEqual([])
    expect(w.log).toContainEqual({ code: 'renamed-folder', path: 'pwn-2' })
  })

  it('gives the later of two folders with one ID a new, reproducible ID', () => {
    const copy = { ...REPO, 'zcopy/node.json': REPO['pwn/node.json']! }
    const first = pull(EMPTY, {}, copy)
    const repaired = first.nodes.find((n) => n.path === 'zcopy')!
    expect(repaired.id).not.toBe(PWN)
    expect(repaired).toMatchObject({ dirty: true, meta: { id: repaired.id } })
    expect(view(pull(EMPTY, {}, copy))).toEqual(view(first))
  })

  it('shows a broken file read-only and ignores nodes below a folder that is no node', () => {
    const w = pull(
      EMPTY,
      {},
      {
        ...REPO,
        'bad/node.json': '{ nope',
        'bad/child/node.json': file(ROP, 'ROP'),
        'plain/deep/node.json': file(NEW, 'x'),
      },
    )
    expect(w.nodes.find((n) => n.path === 'bad')).toMatchObject({
      corrupt: true,
      raw: '{ nope',
      dirty: false,
    })
    expect(w.nodes.find((n) => n.path === 'bad/child')?.id).toBe(ROP)
    expect(w.rootExtraFiles).toContain('plain/deep/node.json')
  })
})

describe('mergeWorkspace: changes on both sides [T6.9, T6.10, FR-SYNC-05, FR-CNF-04]', () => {
  const local = synced(REPO)

  it('returns the very same objects when nothing concerns them', () => {
    const w = pull(local, REPO, { ...REPO, 'web/node.json': file(WEB, 'Web 2') })
    expect(w.nodes.find((n) => n.id === PWN)).toBe(local.nodes.find((n) => n.id === PWN))
    expect(w.canvases[0]).toBe(local.canvases[0])
    expect(w.assets[0]).toBe(local.assets[0])
    expect(w.nodes.find((n) => n.id === WEB)).toMatchObject({
      dirty: false,
      meta: { title: 'Web 2' },
    })
  })

  it('combines a move here with an edit there', () => {
    const moved = edit(local, HEAP, () => ({ path: 'web/heap', parentId: WEB }))
    const w = pull(moved, REPO, { ...REPO, 'pwn/heap/node.json': file(HEAP, 'Heap!') })
    const heap = w.nodes.find((n) => n.id === HEAP)!
    expect(heap).toMatchObject({
      path: 'web/heap',
      basePath: 'pwn/heap',
      dirty: true,
      meta: { title: 'Heap!' },
    })
    expect(w.conflicts).toEqual([])
  })

  it('follows a folder moved on GitHub, with local edits inside it', () => {
    const renamed = edit(local, HEAP, (n) => ({ meta: { ...n.meta, title: 'mine' } }))
    const { ['pwn/heap/node.json']: heapFile, ...rest } = REPO
    const w = pull(renamed, REPO, { ...rest, 'web/heap/node.json': heapFile! })
    expect(w.nodes.find((n) => n.id === HEAP)).toMatchObject({
      path: 'web/heap',
      basePath: 'web/heap',
      parentId: WEB,
      meta: { title: 'mine' },
      dirty: true,
    })
  })

  it('asks when one node was moved to two different parents', () => {
    const repo = { ...REPO, 'rop/node.json': file(ROP, 'ROP') }
    const moved = edit(synced(repo), HEAP, (n) => ({
      path: 'web/heap',
      parentId: WEB,
      meta: { ...n.meta, order: 'b1' },
    }))
    const rest = without(repo, 'pwn/heap/node.json')
    const w = pull(moved, repo, {
      ...rest,
      'rop/heap/node.json': file(HEAP, 'Heap', { order: 'c1' }),
    })
    expect(w.conflicts).toEqual([
      {
        id: `${HEAP}:location`,
        nodeId: HEAP,
        kind: 'location',
        mine: { parentId: WEB },
        theirs: { parentId: ROP, order: 'c1' },
      },
    ])
    expect(w.nodes.find((n) => n.id === HEAP)?.path).toBe('web/heap')
  })

  it('removes nodes deleted on GitHub, but keeps edited ones together with their parents', () => {
    const { ['web/node.json']: web } = REPO
    const onlyWeb: Repo = { 'web/node.json': web! }
    expect(view(pull(local, REPO, onlyWeb))).toEqual({ web: WEB })
    const edited = edit(local, HEAP, (n) => ({ meta: { ...n.meta, title: 'mine' } }))
    const w = pull(edited, REPO, onlyWeb)
    expect(view(w)).toEqual({ pwn: `${PWN} dirty`, 'pwn/heap': `${HEAP} dirty`, web: WEB })
    expect(w.nodes.every((n) => n.id === WEB || n.basePath === null)).toBe(true)
    expect(w.canvases).toMatchObject([{ nodeId: PWN, dirty: true, baseSha: null }])
    expect(w.assets).toMatchObject([{ nodeId: PWN, dirty: true, basePath: null, sha: 'image' }])
    expect(w.log.map((l) => l.path).sort()).toEqual(['pwn', 'pwn/heap'])
    expect(w.conflicts).toEqual([])
  })

  it('keeps a deletion when GitHub did not touch the node', () => {
    const w = pull(remove(local, 'pwn/heap'), REPO, {
      ...REPO,
      'web/node.json': file(WEB, 'Web 2'),
    })
    expect(view(w)).toEqual({ pwn: PWN, web: WEB })
    expect(w.pendingDeletes).toEqual(['pwn/heap/node.json'])
    expect(w.conflicts).toEqual([])
  })

  it.each([
    ['edited', { 'pwn/heap/node.json': file(HEAP, 'Heap!') }, 'pwn/heap', HEAP],
    [
      'given a canvas',
      { 'pwn/heap/canvas.json': serializeCanvasJson(canvas('x')) },
      'pwn/heap',
      HEAP,
    ],
    ['given a child', { 'pwn/heap/rop/node.json': file(ROP, 'ROP') }, 'pwn/heap', HEAP],
  ])(
    'brings back a node deleted here but %s on GitHub, and asks',
    (_name, change, path, nodeId) => {
      const w = pull(remove(local, 'pwn/heap'), REPO, { ...REPO, ...change })
      expect(view(w)).toMatchObject({ pwn: PWN, [path]: nodeId })
      expect(kinds(w)).toEqual([`${nodeId}:deleted`])
      expect(w.pendingDeletes).toEqual([])
    },
  )

  it('brings back the whole deleted folder, and asks only once', () => {
    const repo = { ...REPO, 'pwn/rop/node.json': file(ROP, 'ROP') }
    const gone = remove(synced(repo), 'pwn', 'pwn/heap', 'pwn/rop')
    const w = pull(gone, repo, { ...repo, 'pwn/heap/node.json': file(HEAP, 'Heap!') })
    expect(Object.keys(view(w)).sort()).toEqual(['pwn', 'pwn/heap', 'pwn/rop', 'web'])
    expect(kinds(w).length).toBeGreaterThan(0)
    expect(w.pendingDeletes).toEqual([])
  })

  it('does not bring back a deleted parent whose child was moved out first', () => {
    const moved = edit(local, HEAP, () => ({ path: 'heap', parentId: null }))
    const w = pull(remove(moved, 'pwn'), REPO, { ...REPO, 'web/node.json': file(WEB, 'Web 2') })
    expect(view(w)).toEqual({ heap: `${HEAP} dirty`, web: WEB })
    expect(w.conflicts).toEqual([])
    expect(w.pendingDeletes).toEqual(['pwn/node.json'])
  })

  it('breaks a cycle made by two moves', () => {
    const moved = edit(local, PWN, () => ({ path: 'web/pwn', parentId: WEB }))
    const under = {
      ...moved,
      nodes: moved.nodes.map((n) => (n.id === HEAP ? { ...n, path: 'web/pwn/heap' } : n)),
    }
    const { ['web/node.json']: web, ...rest } = REPO
    const w = pull(under, REPO, { ...rest, 'pwn/web/node.json': web! })
    expect(Object.keys(view(w)).sort()).toEqual(['pwn', 'pwn/heap', 'pwn/web'])
    expect(w.log.some((l) => l.code === 'broke-cycle')).toBe(true)
  })

  it('merges canvas elements, and asks about the same text changed twice', () => {
    const mine = {
      ...local,
      canvases: local.canvases.map((c) => ({
        ...c,
        dirty: true,
        raw: serializeCanvasJson(canvas('mine', 'two')),
      })),
    }
    const clean = pull(mine, REPO, {
      ...REPO,
      'pwn/canvas.json': serializeCanvasJson(canvas('one', '2')),
    })
    expect(clean.canvases[0]).toMatchObject({
      raw: serializeCanvasJson(canvas('mine', '2')),
      dirty: true,
    })
    expect(clean.conflicts).toEqual([])
    const both = pull(mine, REPO, {
      ...REPO,
      'pwn/canvas.json': serializeCanvasJson(canvas('theirs', '2')),
    })
    expect(kinds(both)).toEqual([`${PWN}:element:e_00000000`])
    expect(both.canvases[0]?.raw).toBe(serializeCanvasJson(canvas('mine', '2')))
  })

  it('never gives up local edits for a file that became invalid, and recovers later', () => {
    const edited = edit(local, WEB, (n) => ({ meta: { ...n.meta, title: 'mine' } }))
    const broken = { ...REPO, 'web/node.json': '<<<' }
    const w = pull(edited, REPO, broken)
    const web = w.nodes.find((n) => n.id === WEB)!
    expect(web).toMatchObject({ remoteInvalid: true, dirty: true, meta: { title: 'mine' } })
    expect(web.corrupt).toBe(false)
    const fixed = pull({ ...w, pendingDeletes: new Set() }, broken, {
      ...REPO,
      'web/node.json': file(WEB, 'mine'),
    }).nodes.find((n) => n.id === WEB)!
    expect(fixed).toMatchObject({ dirty: false, meta: { title: 'mine' } })
    expect(fixed.remoteInvalid).toBeUndefined()
    // Without local edits the node is shown read-only, and keeps its identity.
    expect(pull(local, REPO, broken).nodes.find((n) => n.id === WEB)).toMatchObject({
      corrupt: true,
      raw: '<<<',
    })
  })
})
