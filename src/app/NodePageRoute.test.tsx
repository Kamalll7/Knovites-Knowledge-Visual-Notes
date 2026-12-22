import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { NodePageRoute } from '@/app/NodePageRoute'
import { ThemeProvider } from '@/app/ThemeProvider'
import { ToastHost } from '@/app/ToastHost'
import {
  createDexieWorkspaceAdapter,
  createWorkspaceStore,
  type WorkspaceStoreApi,
} from '@/app/store'
import { WorkspaceStoreContext } from '@/app/workspace-context'
import type { CanvasJson } from '@/domain/schema'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'
import { createKnovitesDatabase, getCanvasRecord, saveInvalidRootCanvas } from '@/storage'

function renderNodeRoute(store: WorkspaceStoreApi, initialEntry: string) {
  return render(
    <WorkspaceStoreContext.Provider value={store}>
      <ThemeProvider defaultTheme="dark">
        <ToastHost>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/" element={<div data-testid="map-route-stub">Map View</div>} />
              <Route path="/home" element={<NodePageRoute forcedNodeId={VIRTUAL_ROOT_ID} />} />
              <Route path="/n/:nodeId" element={<NodePageRoute />} />
            </Routes>
          </MemoryRouter>
        </ToastHost>
      </ThemeProvider>
    </WorkspaceStoreContext.Provider>,
  )
}

async function createSeededTestEnv(dbName: string) {
  const indexedDB = new IDBFactory()
  const db = createKnovitesDatabase(dbName, { indexedDB, IDBKeyRange })
  const store = createWorkspaceStore({
    storage: createDexieWorkspaceAdapter(db),
    now: () => '2026-11-27T10:00:00Z',
  })
  await store.getState().hydrate()
  return { db, store }
}

// Load the lazy canvas chunk once up front so `waitFor` measures rendering, not a cold import.
beforeAll(async () => {
  await import('@/features/canvas/CanvasWorkspace')
}, 30_000)

describe('T4.1 NodePageShell & NodePageRoute [T4.1, FR-PAGE]', () => {
  it('loads Home ("__root__") lazily without writing root canvas.json to IndexedDB', async () => {
    const { db, store } = await createSeededTestEnv('t41-home-lazy-test')
    const saveSpy = vi.spyOn(store.getState(), 'savePageCanvas')

    renderNodeRoute(store, '/n/__root__')

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-workspace')).toBeInTheDocument()
    })

    // Opening Home without editing MUST NOT trigger lazy write to IndexedDB
    expect(saveSpy).not.toHaveBeenCalled()
    expect(await getCanvasRecord(db, VIRTUAL_ROOT_ID)).toBeUndefined()
    expect(store.getState().rootHome.hasCanvas).toBe(false)

    store.getState().dispose()
    db.close()
  })

  it('loads a valid persisted node with full breadcrumb, metadata, and navigates back to Map', async () => {
    const { db, store } = await createSeededTestEnv('t41-valid-node-test')
    const pwn = await store.getState().createNode({
      title: 'PWN',
      parentId: null,
      type: 'category',
    })
    if (!pwn.ok) throw new Error(pwn.message)
    const ret2win = await store.getState().createNode({
      title: 'ret2win',
      parentId: pwn.nodeId,
      type: 'technique',
      status: 'practiced',
      tags: ['stack', 'rop'],
    })
    if (!ret2win.ok) throw new Error(ret2win.message)

    renderNodeRoute(store, `/n/${ret2win.nodeId}`)

    expect(screen.getByRole('heading', { name: 'ret2win' })).toBeInTheDocument()
    expect(screen.getByTestId('node-page-breadcrumb')).toHaveTextContent('Home')
    expect(screen.getByTestId('node-page-breadcrumb')).toHaveTextContent('PWN')
    expect(screen.getByTestId('node-page-breadcrumb')).toHaveTextContent('ret2win')
    expect(screen.getByText('#stack')).toBeInTheDocument()
    expect(screen.getByText('#rop')).toBeInTheDocument()
    expect(screen.getByTestId('node-page-save-status')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByTestId('canvas-workspace')).toBeInTheDocument()
    })

    // Back to Map link returns cleanly to '/'
    fireEvent.click(screen.getByRole('link', { name: 'Back to map' }))
    expect(screen.getByTestId('map-route-stub')).toBeInTheDocument()

    store.getState().dispose()
    db.close()
  })

  it('renders a clean Not Found state with Back to map for missing node IDs without loading/saving canvas', async () => {
    const { db, store } = await createSeededTestEnv('t41-not-found-test')
    const loadSpy = vi.spyOn(store.getState(), 'loadPageCanvas')
    const saveSpy = vi.spyOn(store.getState(), 'savePageCanvas')

    renderNodeRoute(store, '/n/01JC8ZQ4M7X2K9T5VB3N6D8ZZZ')

    expect(screen.getByTestId('node-page-not-found')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /not found/i })).toBeInTheDocument()
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument()
    expect(loadSpy).not.toHaveBeenCalled()
    expect(saveSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('link', { name: 'Back to map' }))
    expect(screen.getByTestId('map-route-stub')).toBeInTheDocument()

    store.getState().dispose()
    db.close()
  })

  it('toggles collapsible right side panel and switches between Links, Children, and Info tabs', async () => {
    const { db, store } = await createSeededTestEnv('t41-panel-toggle-test')
    const node = await store.getState().createNode({ title: 'Heap', parentId: null })
    if (!node.ok) throw new Error(node.message)

    renderNodeRoute(store, `/n/${node.nodeId}`)

    const toggleBtn = screen.getByTestId('node-page-panel-toggle')
    const initialExpanded = toggleBtn.getAttribute('aria-expanded') === 'true'
    if (!initialExpanded) {
      fireEvent.click(toggleBtn)
    }

    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
    const panel = screen.getByTestId('node-page-side-panel')
    expect(panel).toBeInTheDocument()

    const linksTab = screen.getByRole('tab', { name: 'Links' })
    const childrenTab = screen.getByRole('tab', { name: 'Children' })
    const infoTab = screen.getByRole('tab', { name: 'Info' })

    expect(linksTab).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(childrenTab)
    expect(childrenTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('node-page-tab-panel-children')).toBeInTheDocument()

    fireEvent.click(infoTab)
    expect(infoTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('node-page-tab-panel-info')).toBeInTheDocument()

    // Collapse panel
    fireEvent.click(toggleBtn)
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('node-page-side-panel')).not.toBeInTheDocument()

    store.getState().dispose()
    db.close()
  })

  it('shows read-only banner for corrupt/newer-schema canvas and preserves demo-ret2win sample route', async () => {
    const { db, store } = await createSeededTestEnv('t41-corrupt-and-sample-test')
    await saveInvalidRootCanvas(db, {
      rawJson: '{"schema":99,"elements":{}}',
      corrupt: true,
      newerSchemaVersion: 99,
    })
    await store.getState().hydrate()

    const { unmount } = renderNodeRoute(store, '/n/__root__')
    expect(screen.getByTestId('node-page-readonly-banner')).toBeInTheDocument()
    unmount()

    renderNodeRoute(store, '/n/demo-ret2win')
    expect(screen.getByRole('heading', { name: 'Node: demo-ret2win' })).toBeInTheDocument()
    expect(screen.queryByTestId('node-page-not-found')).not.toBeInTheDocument()

    store.getState().dispose()
    db.close()
  })
})

describe('node page metadata, children, and info [FR-PAGE-01, FR-PAGE-03, FR-PAGE-04, FR-NODE-01, FR-NODE-06]', () => {
  async function seeded(dbName: string) {
    let now = '2026-11-27T10:00:00Z'
    const indexedDB = new IDBFactory()
    const db = createKnovitesDatabase(dbName, { indexedDB, IDBKeyRange })
    const store = createWorkspaceStore({
      storage: createDexieWorkspaceAdapter(db),
      now: () => now,
    })
    await store.getState().hydrate()
    const parent = await store.getState().createNode({ title: 'PWN', parentId: null })
    if (!parent.ok) throw new Error(parent.message)
    const node = await store.getState().createNode({
      title: 'Heap',
      parentId: parent.nodeId,
      type: 'technique',
      tags: ['heap'],
    })
    if (!node.ok) throw new Error(node.message)
    const setNow = (next: string) => {
      now = next
    }
    const dispose = () => {
      store.getState().dispose()
      db.close()
    }
    return { store, id: node.nodeId, parentId: parent.nodeId, setNow, dispose }
  }
  const openPanel = (tab: string) => {
    const toggle = screen.getByTestId('node-page-panel-toggle')
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
    fireEvent.click(screen.getByRole('tab', { name: tab }))
  }

  it('renames in place: title and updatedAt change, slug and folder do not', async () => {
    const { store, id, setNow, dispose } = await seeded('m4-rename')
    renderNodeRoute(store, `/n/${id}`)
    setNow('2026-12-22T08:00:00Z')

    fireEvent.click(screen.getByTestId('node-page-title'))
    const input = screen.getByTestId('node-page-title-input')
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Title is required.')

    fireEvent.change(input, { target: { value: '  Heap exploitation ' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByRole('heading', { name: 'Heap exploitation' })).toBeInTheDocument()
    const node = store.getState().tree.nodes[id]!
    expect(node.meta.title).toBe('Heap exploitation')
    expect(node.meta.updatedAt).toBe('2026-12-22T08:00:00Z')
    expect(node.meta.createdAt).toBe('2026-11-27T10:00:00Z')
    expect(node.path).toBe('pwn/heap')
    // Keyboard users stay where they were.
    expect(screen.getByTestId('node-page-title')).toHaveFocus()

    fireEvent.click(screen.getByTestId('node-page-title'))
    const again = screen.getByTestId('node-page-title-input')
    fireEvent.change(again, { target: { value: 'discarded' } })
    fireEvent.keyDown(again, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: 'Heap exploitation' })).toBeInTheDocument()
    expect(store.getState().tree.nodes[id]!.meta.title).toBe('Heap exploitation')
    dispose()
  })

  it('edits type, status, and tags, and rejects invalid tags', async () => {
    const { store, id, dispose } = await seeded('m4-meta')
    renderNodeRoute(store, `/n/${id}`)
    const meta = () => store.getState().tree.nodes[id]!.meta

    fireEvent.change(screen.getByTestId('node-page-type'), { target: { value: 'challenge' } })
    await waitFor(() => expect(meta().type).toBe('challenge'))
    fireEvent.change(screen.getByTestId('node-page-status'), { target: { value: 'mastered' } })
    await waitFor(() => expect(meta().status).toBe('mastered'))

    fireEvent.click(screen.getByTestId('node-page-tag-add'))
    const input = screen.getByTestId('node-page-tag-input')
    fireEvent.change(input, { target: { value: 'two words' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a-z')
    expect(meta().tags).toEqual(['heap'])
    fireEvent.change(input, { target: { value: ' #Tcache ' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText('#tcache')).toBeInTheDocument()
    expect(meta().tags).toEqual(['heap', 'tcache'])
    await waitFor(() => expect(input).toHaveValue(''))

    fireEvent.click(screen.getByRole('button', { name: 'Remove tag heap' }))
    await waitFor(() => expect(meta().tags).toEqual(['tcache']))
    dispose()
  })

  it('lists children in sibling order, adds one, and opens it', async () => {
    const { store, id, dispose } = await seeded('m4-children')
    renderNodeRoute(store, `/n/${id}`)
    openPanel('Children')
    expect(screen.getByText('No child nodes yet.')).toBeInTheDocument()

    for (const title of ['tcache', 'fastbin']) {
      fireEvent.change(screen.getByTestId('node-page-add-child-title'), {
        target: { value: title },
      })
      fireEvent.submit(screen.getByTestId('node-page-add-child'))
      expect(await screen.findByRole('link', { name: new RegExp(title) })).toBeInTheDocument()
    }
    const links = within(screen.getByTestId('node-page-children')).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['tcacheConcept', 'fastbinConcept'])

    fireEvent.click(links[1]!)
    expect(await screen.findByRole('heading', { name: 'fastbin' })).toBeInTheDocument()
    expect(screen.getByTestId('node-page-breadcrumb')).toHaveTextContent('Heap')
    dispose()
  })

  it('Info shows created and updated times, the folder, and copies the ID', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const { store, id, dispose } = await seeded('m4-info')
    renderNodeRoute(store, `/n/${id}`)
    openPanel('Info')
    expect(screen.getByTestId('node-page-created').querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-11-27T10:00:00Z',
    )
    expect(screen.getByTestId('node-page-updated').querySelector('time')).not.toBeNull()
    expect(screen.getByTestId('node-page-path')).toHaveTextContent('pwn/heap')
    fireEvent.click(screen.getByTestId('node-page-copy-id'))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(id)
    vi.unstubAllGlobals()
    dispose()
  })

  it('Home offers Add child for top-level nodes but no rename, type, status, or tags', async () => {
    const { store, dispose } = await seeded('m4-home')
    renderNodeRoute(store, '/n/__root__')
    expect(screen.queryByTestId('node-page-title')).not.toBeInTheDocument()
    expect(screen.queryByTestId('node-page-type')).not.toBeInTheDocument()
    expect(screen.queryByTestId('node-page-tag-add')).not.toBeInTheDocument()
    openPanel('Children')
    fireEvent.change(screen.getByTestId('node-page-add-child-title'), { target: { value: 'WEB' } })
    fireEvent.submit(screen.getByTestId('node-page-add-child'))
    expect(await screen.findByRole('link', { name: /WEB/ })).toBeInTheDocument()
    expect(store.getState().tree.rootIds).toHaveLength(2)
    dispose()
  })

  it('a read-only tab shows the same data without any edit control', async () => {
    const { store, id, dispose } = await seeded('m4-readonly')
    store.getState().setReadOnlyTab(true)
    renderNodeRoute(store, `/n/${id}`)
    expect(screen.getByRole('heading', { name: 'Heap' })).toBeInTheDocument()
    expect(screen.getByText('Technique')).toBeInTheDocument()
    expect(screen.getByText('#heap')).toBeInTheDocument()
    for (const testId of ['node-page-title', 'node-page-type', 'node-page-tag-add']) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Remove tag heap' })).not.toBeInTheDocument()
    openPanel('Children')
    expect(screen.queryByTestId('node-page-add-child')).not.toBeInTheDocument()
    dispose()
  })

  it('coming back to a node before the next one loaded shows the latest saved canvas', async () => {
    const { store, id, parentId, dispose } = await seeded('m4-stale-canvas')
    const text = (value: string): CanvasJson => ({
      schema: 2,
      elements: {
        e_aaaaaaa1: {
          type: 'text',
          x: 0,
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
    await store.getState().savePageCanvas(id, text('old'))
    const load = store.getState().loadPageCanvas
    const view = (nodeId: string) => (
      <WorkspaceStoreContext.Provider value={store}>
        <ThemeProvider defaultTheme="dark">
          <ToastHost>
            <MemoryRouter>
              <NodePageRoute forcedNodeId={nodeId} />
            </MemoryRouter>
          </ToastHost>
        </ThemeProvider>
      </WorkspaceStoreContext.Provider>
    )
    // The parent's canvas never finishes loading.
    store.setState({
      loadPageCanvas: (nodeId) => (nodeId === parentId ? new Promise(() => {}) : load(nodeId)),
    })
    const { rerender } = render(view(id))
    expect(await screen.findByTestId('canvas-text-node-e_aaaaaaa1')).toHaveTextContent('old')
    await store.getState().savePageCanvas(id, text('new'))
    rerender(view(parentId))
    rerender(view(id))
    expect(await screen.findByTestId('canvas-text-node-e_aaaaaaa1')).toHaveTextContent('new')
    dispose()
  })

  it('a corrupt node inside a folder opens from the Children list with its banner', async () => {
    const { store, parentId, dispose } = await seeded('m4-corrupt-child')
    const state = store.getState()
    const heap = state.tree.nodes[state.tree.nodes[parentId]!.childrenIds[0]!]!
    const corruptId = '__corrupt__:pwn/broken'
    store.setState({
      tree: {
        ...state.tree,
        nodes: {
          ...state.tree.nodes,
          [parentId]: {
            ...state.tree.nodes[parentId]!,
            childrenIds: [...state.tree.nodes[parentId]!.childrenIds, corruptId],
          },
          [corruptId]: {
            ...heap,
            id: corruptId,
            path: 'pwn/broken',
            slug: 'broken',
            corrupt: true,
            meta: { ...heap.meta, title: 'broken' },
          },
        },
      },
    })
    renderNodeRoute(store, `/n/${parentId}`)
    openPanel('Children')
    fireEvent.click(await screen.findByRole('link', { name: /broken/ }))
    expect(await screen.findByRole('heading', { name: 'broken' })).toBeInTheDocument()
    expect(screen.queryByTestId('node-page-title')).not.toBeInTheDocument()
    dispose()
  })
})
