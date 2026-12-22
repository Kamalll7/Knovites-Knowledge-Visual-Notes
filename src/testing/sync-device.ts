import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { createDexieWorkspaceAdapter, createWorkspaceStore } from '@/app/store'
import type { CanvasJson, CanvasTextElement } from '@/domain/schema'
import { createKnovitesDatabase, saveConnection } from '@/storage'
import { SyncEngine } from '@/sync/engine'
import { GitHubClient } from '@/sync/github-client'
import type { FakeGitHub } from '@/testing/fake-github'

let counter = 0

/** One browser with its own database, using the real store and sync engine on a fake GitHub. */
export async function createSyncDevice(github: FakeGitHub) {
  counter += 1
  const deviceNumber = counter
  let ids = 0
  const db = createKnovitesDatabase(`device-${deviceNumber}`, {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  })
  const store = createWorkspaceStore({
    storage: createDexieWorkspaceAdapter(db),
    undoTimeoutMs: 1_000_000,
    generateId: () => {
      ids += 1
      return `01KZ${String(deviceNumber).padStart(6, '0')}${String(ids).padStart(16, '0')}`
    },
  })
  const connection = {
    owner: github.owner,
    repo: github.repo,
    branch: github.defaultBranch,
    token: github.token,
  }
  await saveConnection(db, connection)
  await store.getState().hydrate()
  const engine = new SyncEngine({
    db,
    branch: connection.branch,
    client: new GitHubClient({ ...connection, fetch: github.fetch, sleep: async () => {} }),
    applyExternal: (step) => store.getState().applyExternal(step),
  })
  store.getState().setRemoteContent({
    loadCanvas: (nodeId) => engine.loadCanvas(nodeId),
    loadAsset: (nodeId, path) => engine.loadAsset(nodeId, path),
  })

  const state = () => store.getState()
  const idOf = (title: string) => {
    const node = Object.values(state().tree.nodes).find((n) => n.meta.title === title)
    if (!node) throw new Error(`No node called ${title}`)
    return node.id
  }
  return {
    db,
    store,
    engine,
    state,
    idOf,
    pull: () => engine.pull(),
    push: () => engine.push(),
    add: async (title: string, parent: string | null = null) => {
      const result = await state().createNode({
        title,
        parentId: parent === null ? null : idOf(parent),
      })
      if (!result.ok) throw new Error(result.message)
      return result.nodeId
    },
    remove: async (title: string) => {
      const result = await state().deleteNode(idOf(title))
      if (!result.ok) throw new Error(result.message)
      await state().finalizePendingDelete()
    },
    /** Replaces the text of one element, or removes it with `null`. */
    write: async (nodeId: string, elementId: string, text: string | null) => {
      const page = await state().loadPageCanvas(nodeId)
      const elements = { ...page.doc.elements }
      if (text === null) delete elements[elementId]
      else elements[elementId] = textElement(text)
      const saved = await state().savePageCanvas(nodeId, { ...page.doc, elements }, page.revision)
      if (!saved.ok) throw new Error(saved.message)
    },
    texts: async (nodeId: string) => canvasTexts((await state().loadPageCanvas(nodeId)).doc),
    paths: () =>
      Object.values(state().tree.nodes)
        .map((n) => n.path)
        .sort(),
  }
}

export type SyncDevice = Awaited<ReturnType<typeof createSyncDevice>>

export function textElement(text: string): CanvasTextElement {
  return {
    type: 'text',
    x: 0,
    y: 0,
    w: 320,
    z: 'a0',
    style: { bg: 'auto', border: 'auto' },
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
    updatedAt: '2026-12-01T00:00:00Z',
  }
}

export function canvasTexts(doc: CanvasJson): string[] {
  return Object.values(doc.elements)
    .map((el) => (el.type === 'text' ? (el.content.content?.[0]?.content?.[0]?.text ?? '') : ''))
    .sort()
}
