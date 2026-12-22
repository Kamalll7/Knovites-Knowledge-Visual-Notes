import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@/app/ThemeProvider'
import {
  CANVAS_SCHEMA_VERSION,
  createEmptyCanvas,
  type CanvasImageElement,
  type CanvasJson,
  type CanvasTextElement,
} from '@/domain/schema'
import type { CanvasAssetPort } from '@/features/canvas/canvas-assets'
import { CanvasWorkspace, type CanvasNotice } from '@/features/canvas/CanvasWorkspace'
import { createPlainTextDoc } from '@/features/canvas/canvas-model'
import { sortedElementIdsByZ } from '@/features/canvas/canvas-operations'

const capturedFlowProps: Array<Record<string, unknown>> = []
const viewportState = { zoom: 1 }
const setCenterMock = vi.fn()
const fitViewMock = vi.fn()

vi.mock('@xyflow/react', () => {
  return {
    ReactFlowProvider: ({ children }: { children: ReactNode }) => (
      <div data-testid="rf-provider">{children}</div>
    ),
    ReactFlow: (props: Record<string, unknown>) => {
      capturedFlowProps.push(props)
      const nodes = (props['nodes'] as Array<Record<string, unknown>>) ?? []
      const nodeTypes = (props['nodeTypes'] as Record<string, React.ComponentType<unknown>>) ?? {}
      return (
        <div
          data-testid="mock-react-flow"
          data-only-render-visible={String(Boolean(props['onlyRenderVisibleElements']))}
        >
          {nodes.map((node) => {
            const NodeComp = nodeTypes[String(node['type'])]
            return <div key={String(node['id'])}>{NodeComp ? <NodeComp {...node} /> : null}</div>
          })}
          {props['children'] as ReactNode}
        </div>
      )
    },
    Background: () => <div data-testid="rf-background" />,
    BackgroundVariant: { Dots: 'dots', Lines: 'lines', Cross: 'cross' },
    Controls: ({ children }: { children?: ReactNode }) => (
      <div data-testid="rf-controls">{children}</div>
    ),
    ControlButton: (props: React.ComponentProps<'button'>) => <button type="button" {...props} />,
    SelectionMode: { Partial: 'partial', Full: 'full' },
    ResizeControlVariant: { Handle: 'handle', Line: 'line' },
    NodeResizeControl: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    useKeyPress: () => false,
    useReactFlow: () => ({
      screenToFlowPosition: (p: { x: number; y: number }) => p,
      getViewport: () => ({ x: 0, y: 0, zoom: viewportState.zoom }),
      getInternalNode: () => ({ measured: { width: 320, height: 100 } }),
      setCenter: setCenterMock,
      fitView: fitViewMock,
    }),
    useReactFlowStoreApi: () => ({ optionsStore: { setState: vi.fn() } }),
    ViewportPortal: ({ children }: { children: ReactNode }) => (
      <div data-testid="mock-viewport-portal">{children}</div>
    ),
    useViewportStore: (selector: (s: unknown) => unknown) =>
      selector({ transform: [0, 0, viewportState.zoom], width: 1000, height: 700 }),
    useInternalNode: () => ({ measured: { width: 320, height: 100 } }),
  }
})

const NOW = '2026-12-02T10:00:00Z'

function textEl(z: string, x = 100): CanvasTextElement {
  return {
    type: 'text',
    x,
    y: 100,
    w: 320,
    z,
    style: { bg: 'auto', border: 'auto' },
    content: createPlainTextDoc(`note ${z}`),
    updatedAt: NOW,
  }
}

function twoNoteDoc(): CanvasJson {
  return {
    schema: CANVAS_SCHEMA_VERSION,
    elements: { e_aaaaaaa1: textEl('a0'), e_aaaaaaa2: textEl('a1', 300) },
  }
}

function lastFlowProps(): Record<string, unknown> {
  return capturedFlowProps.at(-1)!
}

function selectNodes(...ids: string[]) {
  const onNodesChange = lastFlowProps()['onNodesChange'] as (changes: unknown) => void
  act(() => {
    onNodesChange({ toArray: () => ids.map((id) => ({ type: 'select', id, selected: true })) })
  })
}

function renderWorkspace(
  doc: CanvasJson,
  opts: {
    readOnly?: boolean
    onSaveDoc?: (doc: CanvasJson) => Promise<boolean>
    assets?: CanvasAssetPort
    onNotify?: (notice: CanvasNotice) => void
  } = {},
) {
  return render(
    <ThemeProvider defaultTheme="dark">
      <input data-testid="outside-input" />
      <CanvasWorkspace
        nodeId="01JC8ZQ4M7X2K9T5VB3N6D8RHW"
        initialDoc={doc}
        isHome={false}
        readOnly={opts.readOnly ?? false}
        onSaveDoc={opts.onSaveDoc}
        assets={opts.assets}
        onNotify={opts.onNotify}
      />
    </ThemeProvider>,
  )
}

describe('CanvasWorkspace React Flow culling & autosave integration [T4.2, FR-CVS-01, FR-CVS-07]', () => {
  beforeEach(() => {
    capturedFlowProps.length = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('enables onlyRenderVisibleElements on ReactFlow and saves new text boxes via 400 ms debounce', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(createEmptyCanvas(), { onSaveDoc })

    expect(lastFlowProps()['onlyRenderVisibleElements']).toBe(true)
    expect(screen.getByTestId('canvas-empty-overlay')).toBeInTheDocument()
    // Polish from T4.2 review: the corner "Add text" is hidden while the empty state shows its own.
    expect(screen.queryByTestId('canvas-add-text')).not.toBeInTheDocument()
    expect(onSaveDoc).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('canvas-empty-add-text'))
    expect(screen.queryByTestId('canvas-empty-overlay')).not.toBeInTheDocument()
    expect(screen.getByTestId('canvas-add-text')).toBeInTheDocument()
    expect(onSaveDoc).not.toHaveBeenCalled()

    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    expect(onSaveDoc).toHaveBeenCalledTimes(1)
    expect(Object.keys(onSaveDoc.mock.calls[0]![0].elements)).toHaveLength(1)
  })

  it('"Add text" cascades instead of stacking boxes exactly on top of each other [FR-CVS-02]', () => {
    renderWorkspace(createEmptyCanvas())
    fireEvent.click(screen.getByTestId('canvas-empty-add-text'))
    fireEvent.click(screen.getByTestId('canvas-add-text'))
    fireEvent.click(screen.getByTestId('canvas-add-text'))
    const nodes = lastFlowProps()['nodes'] as Array<{ position: { x: number; y: number } }>
    expect(nodes).toHaveLength(3)
    expect(new Set(nodes.map((n) => `${n.position.x},${n.position.y}`)).size).toBe(3)
  })

  it('Shift+1 fits the content, and does nothing on an empty canvas [FR-CVS-01]', () => {
    fitViewMock.mockReset()
    const press = () =>
      fireEvent.keyDown(document.body, { key: '!', code: 'Digit1', shiftKey: true })
    const empty = renderWorkspace(createEmptyCanvas())
    press()
    expect(fitViewMock).not.toHaveBeenCalled()
    empty.unmount()
    renderWorkspace(twoNoteDoc())
    press()
    expect(fitViewMock).toHaveBeenCalledTimes(1)
  })

  it('does not write root Home canvas on read-only open/unmount without edits', () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)

    const { unmount } = render(
      <ThemeProvider defaultTheme="dark">
        <CanvasWorkspace
          nodeId="__root__"
          initialDoc={createEmptyCanvas()}
          isHome={true}
          readOnly={false}
          onSaveDoc={onSaveDoc}
        />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('canvas-empty-overlay')).toBeInTheDocument()
    unmount()
    expect(onSaveDoc).not.toHaveBeenCalled()
  })
})

describe('CanvasWorkspace manipulation [T4.3, FR-CVS-02, FR-CVS-03, FR-CVS-05]', () => {
  beforeEach(() => {
    capturedFlowProps.length = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('read-only disables drag, selection, toolbars, and shortcuts', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(twoNoteDoc(), { readOnly: true, onSaveDoc })

    const props = lastFlowProps()
    expect(props['nodesDraggable']).toBe(false)
    expect(props['elementsSelectable']).toBe(false)
    expect(props['selectionOnDrag']).toBe(false)
    expect(screen.queryByTestId('canvas-toolbar')).not.toBeInTheDocument()

    selectNodes('e_aaaaaaa1')
    expect(screen.queryByTestId('canvas-selection-toolbar')).not.toBeInTheDocument()
    // Shortcuts are not even registered: the browser keeps its default behavior (not prevented).
    expect(fireEvent.keyDown(window, { key: 'Delete' })).toBe(true)
    expect(fireEvent.keyDown(window, { key: 'd', ctrlKey: true })).toBe(true)
    expect(fireEvent.keyDown(window, { key: 'ArrowLeft' })).toBe(true)

    // Drag stop in read-only must not commit either.
    const onNodeDragStop = lastFlowProps()['onNodeDragStop'] as (...args: unknown[]) => void
    act(() => {
      onNodeDragStop({}, {}, [{ id: 'e_aaaaaaa1', position: { x: 999, y: 999 } }])
    })
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(onSaveDoc).not.toHaveBeenCalled()
    expect(screen.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '2')
  })

  it('ignores Delete/Backspace/Ctrl+D while focus is inside an <input>', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(twoNoteDoc(), { onSaveDoc })
    selectNodes('e_aaaaaaa1')

    const input = screen.getByTestId('outside-input')
    input.focus()
    fireEvent.keyDown(input, { key: 'Delete' })
    fireEvent.keyDown(input, { key: 'Backspace' })
    fireEvent.keyDown(input, { key: 'd', ctrlKey: true })
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(onSaveDoc).not.toHaveBeenCalled()
    expect(screen.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '2')

    // Outside of inputs the same shortcuts act on the selection.
    fireEvent.keyDown(document.body, { key: 'd', ctrlKey: true })
    expect(screen.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '3')
    fireEvent.keyDown(document.body, { key: 'Delete' })
    expect(screen.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '2')
  })

  it('selection toolbar sets frameless style, z-order, and autosaves once', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(twoNoteDoc(), { onSaveDoc })
    selectNodes('e_aaaaaaa1')

    expect(screen.getByTestId('canvas-selection-toolbar')).toHaveAttribute(
      'data-selected-count',
      '1',
    )
    fireEvent.click(screen.getByTestId('canvas-style-frame-toggle'))
    fireEvent.click(screen.getByTestId('canvas-bring-to-front'))

    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    expect(onSaveDoc).toHaveBeenCalledTimes(1)
    const saved = onSaveDoc.mock.calls[0]![0]
    expect((saved.elements.e_aaaaaaa1 as CanvasTextElement).style).toEqual({
      bg: 'none',
      border: 'none',
    })
    expect(sortedElementIdsByZ(saved)).toEqual(['e_aaaaaaa2', 'e_aaaaaaa1'])
  })

  it('commits a drag once at drag stop and nudges with arrow keys', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(twoNoteDoc(), { onSaveDoc })
    const onNodeDragStop = lastFlowProps()['onNodeDragStop'] as (...args: unknown[]) => void
    act(() => {
      onNodeDragStop({}, {}, [{ id: 'e_aaaaaaa1', position: { x: 140.4, y: 210.6 } }])
    })
    selectNodes('e_aaaaaaa1')
    fireEvent.keyDown(document.body, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    expect(onSaveDoc).toHaveBeenCalledTimes(1)
    expect(onSaveDoc.mock.calls[0]![0].elements.e_aaaaaaa1).toMatchObject({ x: 150, y: 210 })
  })
})

describe('CanvasWorkspace text edit mode [T4.4, FR-CVS-04, FR-TXT-01]', () => {
  beforeEach(() => {
    capturedFlowProps.length = 0
    viewportState.zoom = 1
    setCenterMock.mockReset()
  })

  function doubleClickNode(id: string, type = 'canvasText') {
    const onNodeDoubleClick = lastFlowProps()['onNodeDoubleClick'] as (...args: unknown[]) => void
    act(() => {
      onNodeDoubleClick({}, { id, type })
    })
  }

  const workspace = () => screen.getByTestId('canvas-workspace')

  it('double-click mounts exactly one live editor in the viewport portal with the format toolbar', () => {
    renderWorkspace(twoNoteDoc())
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(0)

    doubleClickNode('e_aaaaaaa1')
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa1')
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(1)
    expect(screen.getByTestId('mock-viewport-portal')).toContainElement(
      screen.getByTestId('canvas-editor-e_aaaaaaa1'),
    )
    expect(screen.getByTestId('canvas-format-toolbar')).toBeInTheDocument()
    expect(screen.queryByTestId('canvas-selection-toolbar')).not.toBeInTheDocument()
    // The node slot keeps an invisible placeholder (handles/drag) and the grip as drag handle.
    const editingNode = (lastFlowProps()['nodes'] as Array<Record<string, unknown>>).find(
      (n) => n['id'] === 'e_aaaaaaa1',
    )!
    expect(editingNode['dragHandle']).toBe('.knovites-drag-handle')
    expect(screen.getByTestId('canvas-text-node-e_aaaaaaa1')).toHaveStyle({ visibility: 'hidden' })

    // Switching boxes keeps a single instance.
    doubleClickNode('e_aaaaaaa2')
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa2')
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(1)
  })

  it('while editing, canvas shortcuts are inert even when focus left the editor; Escape exits', () => {
    renderWorkspace(twoNoteDoc())
    doubleClickNode('e_aaaaaaa1')
    act(() => {
      document.body.focus()
    })
    fireEvent.keyDown(document.body, { key: 'Delete' })
    fireEvent.keyDown(document.body, { key: 'd', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'h' })
    expect(workspace()).toHaveAttribute('data-element-count', '2')
    expect(workspace()).toHaveAttribute('data-tool', 'select')
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa1')

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(workspace()).not.toHaveAttribute('data-editing-id')
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(0)
    expect(workspace()).toHaveAttribute('data-selected-count', '1')
  })

  it('Enter edits the single selected text box; pointer down outside exits, toolbar does not', () => {
    renderWorkspace(twoNoteDoc())
    selectNodes('e_aaaaaaa2')
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa2')

    fireEvent.pointerDown(screen.getByTestId('canvas-format-toolbar'))
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa2')
    fireEvent.pointerDown(screen.getByTestId('canvas-editor-e_aaaaaaa2'))
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa2')

    fireEvent.pointerDown(screen.getByTestId('outside-input'))
    expect(workspace()).not.toHaveAttribute('data-editing-id')
  })

  it('zooms to 0.7 and centers the box only when entering edit below 0.7', () => {
    renderWorkspace(twoNoteDoc())
    doubleClickNode('e_aaaaaaa1')
    expect(setCenterMock).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'Escape' })

    viewportState.zoom = 0.4
    doubleClickNode('e_aaaaaaa1')
    expect(setCenterMock).toHaveBeenCalledTimes(1)
    const [cx, cy, options] = setCenterMock.mock.calls[0]!
    expect(cx).toBe(100 + 320 / 2)
    expect(cy).toBe(100 + 100 / 2)
    expect(options).toMatchObject({ zoom: 0.7 })
  })

  it('read-only never enters edit mode', () => {
    renderWorkspace(twoNoteDoc(), { readOnly: true })
    doubleClickNode('e_aaaaaaa1')
    expect(workspace()).not.toHaveAttribute('data-editing-id')
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(0)
  })

  it('text tool click creates an empty box directly in edit mode', () => {
    renderWorkspace(twoNoteDoc())
    fireEvent.click(screen.getByTestId('canvas-tool-text'))
    const onPaneClick = lastFlowProps()['onPaneClick'] as (event: unknown) => void
    act(() => {
      onPaneClick({ clientX: 500, clientY: 400 })
    })
    expect(workspace()).toHaveAttribute('data-element-count', '3')
    expect(workspace().getAttribute('data-editing-id')).toMatch(/^e_[a-z0-9]{8}$/)
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(1)
  })
})

describe('CanvasWorkspace whole-box formatting [T4.5, FR-TXT-05]', () => {
  beforeEach(() => {
    capturedFlowProps.length = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const contentOf = (doc: CanvasJson, id: string) =>
    JSON.stringify((doc.elements[id] as CanvasTextElement).content)

  it('Ctrl+B and the toolbar buttons format the whole selected box without edit mode', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(twoNoteDoc(), { onSaveDoc })

    // Nothing selected: the browser default is kept.
    expect(fireEvent.keyDown(document.body, { key: 'b', ctrlKey: true })).toBe(true)

    selectNodes('e_aaaaaaa1')
    expect(fireEvent.keyDown(document.body, { key: 'b', ctrlKey: true })).toBe(false)
    expect(screen.getByTestId('canvas-box-bold')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('canvas-box-italic'))
    expect(document.querySelectorAll('.ProseMirror')).toHaveLength(0)

    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    expect(onSaveDoc).toHaveBeenCalledTimes(1)
    const saved = onSaveDoc.mock.calls[0]![0]
    expect(contentOf(saved, 'e_aaaaaaa1')).toContain('"bold"')
    expect(contentOf(saved, 'e_aaaaaaa1')).toContain('"italic"')
    expect(contentOf(saved, 'e_aaaaaaa2')).not.toContain('"bold"')

    // Toggling again removes the mark from the whole box.
    fireEvent.click(screen.getByTestId('canvas-box-bold'))
    expect(screen.getByTestId('canvas-box-bold')).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('CanvasWorkspace canvas undo/redo [T4.7, FR-CVS-06]', () => {
  beforeEach(() => {
    capturedFlowProps.length = 0
    viewportState.zoom = 1
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const workspace = () => screen.getByTestId('canvas-workspace')
  const undo = () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
  const redo = () => fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true })
  const nodeOf = (id: string) =>
    (lastFlowProps()['nodes'] as Array<{ id: string; position: { x: number; y: number } }>).find(
      (n) => n.id === id,
    )
  const liveEditor = (): Editor =>
    (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor

  it('undoes and redoes move, style, and delete one gesture at a time, then autosaves', async () => {
    const onSaveDoc = vi.fn<(doc: CanvasJson) => Promise<boolean>>().mockResolvedValue(true)
    renderWorkspace(twoNoteDoc(), { onSaveDoc })

    // Nothing to undo yet: the browser default is kept.
    expect(undo()).toBe(true)

    const onNodeDragStop = lastFlowProps()['onNodeDragStop'] as (...args: unknown[]) => void
    act(() => {
      onNodeDragStop({}, {}, [{ id: 'e_aaaaaaa1', position: { x: 400, y: 500 } }])
    })
    selectNodes('e_aaaaaaa1')
    fireEvent.click(screen.getByTestId('canvas-style-frame-toggle'))
    fireEvent.keyDown(document.body, { key: 'Delete' })
    expect(workspace()).toHaveAttribute('data-element-count', '1')

    expect(undo()).toBe(false) // handled → default prevented
    expect(workspace()).toHaveAttribute('data-element-count', '2')
    undo()
    expect(screen.getByTestId('canvas-card-surface-e_aaaaaaa1')).toHaveAttribute(
      'data-frame-mode',
      'card',
    )
    undo()
    expect(nodeOf('e_aaaaaaa1')!.position).toEqual({ x: 100, y: 100 })
    expect(undo()).toBe(true) // history exhausted

    redo()
    expect(nodeOf('e_aaaaaaa1')!.position).toEqual({ x: 400, y: 500 })
    redo()
    expect(screen.getByTestId('canvas-card-surface-e_aaaaaaa1')).toHaveAttribute(
      'data-frame-mode',
      'none',
    )
    redo()
    expect(workspace()).toHaveAttribute('data-element-count', '1')
    expect(redo()).toBe(true)

    // Undo back to the start: the autosave writes the restored document.
    undo()
    undo()
    undo()
    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    expect(onSaveDoc).toHaveBeenCalled()
    expect(onSaveDoc.mock.calls.at(-1)![0]).toEqual(twoNoteDoc())
  })

  it('a new edit after undo discards the redo branch', () => {
    renderWorkspace(twoNoteDoc())
    selectNodes('e_aaaaaaa1')
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    undo()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    redo()
    expect(nodeOf('e_aaaaaaa1')!.position).toEqual({ x: 100, y: 101 })
  })

  it('records a whole edit session as one step; Ctrl+Z inside the editor stays with ProseMirror', () => {
    renderWorkspace(twoNoteDoc())
    selectNodes('e_aaaaaaa2')
    fireEvent.keyDown(document.body, { key: 'ArrowRight' }) // step 1 (before the session)

    const onNodeDoubleClick = lastFlowProps()['onNodeDoubleClick'] as (...args: unknown[]) => void
    act(() => {
      onNodeDoubleClick({}, { id: 'e_aaaaaaa1', type: 'canvasText' })
    })
    act(() => {
      liveEditor().commands.insertContentAt(1, 'A')
    })
    act(() => {
      liveEditor().commands.insertContentAt(1, 'B')
    })
    act(() => {
      liveEditor().commands.insertContentAt(1, 'C')
    })
    // Canvas shortcuts are inert while editing: Ctrl+Z on the page does not touch canvas history.
    expect(undo()).toBe(true)
    expect(liveEditor().getText()).toBe('CBAnote a0')

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByTestId('canvas-card-surface-e_aaaaaaa1')).toHaveTextContent('CBAnote a0')

    undo() // the whole session at once
    expect(screen.getByTestId('canvas-card-surface-e_aaaaaaa1')).toHaveTextContent(/^note a0$/)
    expect(nodeOf('e_aaaaaaa2')!.position).toEqual({ x: 301, y: 100 })
    undo() // the nudge before the session
    expect(nodeOf('e_aaaaaaa2')!.position).toEqual({ x: 300, y: 100 })
    redo()
    redo()
    expect(screen.getByTestId('canvas-card-surface-e_aaaaaaa1')).toHaveTextContent('CBAnote a0')
  })

  it('an edit session without changes records nothing; creating a box and typing are two steps', () => {
    renderWorkspace(twoNoteDoc())
    const onNodeDoubleClick = lastFlowProps()['onNodeDoubleClick'] as (...args: unknown[]) => void
    act(() => {
      onNodeDoubleClick({}, { id: 'e_aaaaaaa1', type: 'canvasText' })
    })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(undo()).toBe(true) // nothing recorded

    fireEvent.click(screen.getByTestId('canvas-tool-text'))
    const onPaneClick = lastFlowProps()['onPaneClick'] as (event: unknown) => void
    act(() => {
      onPaneClick({ clientX: 50, clientY: 60 })
    })
    expect(workspace()).toHaveAttribute('data-element-count', '3')
    act(() => {
      liveEditor().commands.insertContent('typed')
    })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    const created = [...document.querySelectorAll('[data-testid^="canvas-card-surface-e_"]')].find(
      (el) => el.textContent?.includes('typed'),
    )
    expect(created).toBeDefined()

    undo()
    expect(workspace()).toHaveAttribute('data-element-count', '3')
    expect(document.body.textContent).not.toContain('typed')
    undo()
    expect(workspace()).toHaveAttribute('data-element-count', '2')
    expect(undo()).toBe(true)
  })

  it('keeps at most 100 canvas steps', () => {
    renderWorkspace(twoNoteDoc())
    selectNodes('e_aaaaaaa1')
    for (let i = 0; i < 105; i++) fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(nodeOf('e_aaaaaaa1')!.position.x).toBe(205)
    let undone = 0
    while (!undo()) undone++
    expect(undone).toBe(100)
    expect(nodeOf('e_aaaaaaa1')!.position.x).toBe(105)
  })

  it('read-only never undoes', () => {
    renderWorkspace(twoNoteDoc(), { readOnly: true })
    expect(undo()).toBe(true)
  })
})

describe('CanvasWorkspace image import [T4.8, FR-IMG-01, FR-IMG-02, FR-IMG-03]', () => {
  beforeEach(() => {
    capturedFlowProps.length = 0
    viewportState.zoom = 1
  })

  const workspace = () => screen.getByTestId('canvas-workspace')
  const gif = (w: number, h: number, name = 'a.gif', seed = 0) => {
    const data = new Uint8Array(32)
    data.set([...'GIF89a'].map((c) => c.charCodeAt(0)))
    data.set([w & 255, w >> 8, h & 255, h >> 8], 6)
    data[20] = seed
    return new File([data], name, { type: 'image/gif' })
  }
  const svg = () =>
    new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'x.svg', {
      type: 'image/svg+xml',
    })
  const imagesOf = () =>
    (
      lastFlowProps()['nodes'] as Array<{
        id: string
        type: string
        data: { element: CanvasImageElement }
      }>
    )
      .filter((n) => n.type === 'canvasImage')
      .map((n) => ({ id: n.id, ...n.data.element }))

  function makePort() {
    const stored = new Map<string, Blob>()
    const port = {
      load: vi.fn(async (path: string) => stored.get(path) ?? null),
      save: vi.fn(async (path: string, blob: Blob) => {
        stored.set(path, blob)
        return { ok: true as const }
      }),
      copyFrom: vi.fn(async () => ({ ok: true as const })),
    }
    return { port, stored }
  }

  function pasteFiles(files: File[], target: EventTarget = document.body) {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { files, getData: () => '', types: ['Files'] },
    })
    act(() => {
      target.dispatchEvent(event)
    })
    return event
  }

  it('the Image button opens the picker; chosen files become one undoable, selected image element', async () => {
    const { port } = makePort()
    renderWorkspace(twoNoteDoc(), { assets: port })
    const input = screen.getByTestId('canvas-image-input') as HTMLInputElement
    expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,image/webp,image/gif')
    expect(input.multiple).toBe(true)
    const click = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByTestId('canvas-tool-image'))
    expect(click).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.body, { key: 'i' })
    expect(click).toHaveBeenCalledTimes(2)

    fireEvent.change(input, { target: { files: [gif(960, 540)] } })
    await waitFor(() => expect(workspace()).toHaveAttribute('data-element-count', '3'))
    expect(port.save).toHaveBeenCalledWith(
      expect.stringMatching(/^assets\/[0-9a-f]{16}\.gif$/),
      expect.any(Blob),
    )
    const [image] = imagesOf()
    expect(image).toMatchObject({ w: 480, h: 270, nw: 960, nh: 540 })
    expect(image!.asset).toBe(port.save.mock.calls[0]![0])
    expect(workspace()).toHaveAttribute('data-selected-count', '1')
    expect(workspace()).toHaveAttribute('data-importing', '0')

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(workspace()).toHaveAttribute('data-element-count', '2')
  })

  it('pasting image files adds them; SVG and unsupported files are rejected with a notice', async () => {
    const { port } = makePort()
    const onNotify = vi.fn()
    renderWorkspace(twoNoteDoc(), { assets: port, onNotify })
    const event = pasteFiles([gif(100, 50), svg()])
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(workspace()).toHaveAttribute('data-element-count', '3'))
    await waitFor(() => expect(onNotify).toHaveBeenCalledTimes(1))
    expect(onNotify.mock.calls[0]![0]).toMatchObject({
      variant: 'error',
      description: expect.stringContaining('SVG'),
    })
    expect(port.save).toHaveBeenCalledTimes(1)
  })

  it('dropping several files cascades them from the drop point by 24 px as one step', async () => {
    const { port } = makePort()
    renderWorkspace(twoNoteDoc(), { assets: port })
    const surface = screen.getByTestId('canvas-drop-target')
    const files = [gif(200, 100, 'a.gif', 1), gif(200, 100, 'b.gif', 2)]
    const dataTransfer = { files, types: ['Files'], dropEffect: 'none' }
    const over = fireEvent.dragOver(surface, { dataTransfer })
    expect(over).toBe(false) // default prevented → drop allowed
    // jsdom has no DragEvent: a MouseEvent carries the drop coordinates.
    const drop = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: 600,
      clientY: 300,
    })
    Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer })
    act(() => {
      surface.dispatchEvent(drop)
    })
    expect(drop.defaultPrevented).toBe(true)
    await waitFor(() => expect(workspace()).toHaveAttribute('data-element-count', '4'))
    const [a, b] = imagesOf()
    expect(b!.x - a!.x).toBe(24)
    expect(b!.y - a!.y).toBe(24)
    expect(a).toMatchObject({ x: 600 - 100, y: 300 - 50 })
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(workspace()).toHaveAttribute('data-element-count', '2')
  })

  it('pasting inside the text editor adds a separate image beside the edited box', async () => {
    const { port } = makePort()
    renderWorkspace(twoNoteDoc(), { assets: port })
    const onNodeDoubleClick = lastFlowProps()['onNodeDoubleClick'] as (...args: unknown[]) => void
    act(() => {
      onNodeDoubleClick({}, { id: 'e_aaaaaaa1', type: 'canvasText' })
    })
    const editorDom = document.querySelector('.ProseMirror')!
    const event = pasteFiles([gif(100, 100)], editorDom)
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(workspace()).toHaveAttribute('data-element-count', '3'))
    // Box e_aaaaaaa1 is at x 100, y 100, w 320 → image top-left at (100 + 320 + 24, 100).
    expect(imagesOf()[0]).toMatchObject({ x: 444, y: 100, w: 100, h: 100 })
    expect(workspace()).toHaveAttribute('data-editing-id', 'e_aaaaaaa1')
    expect(liveEditorText()).toBe('note a0')
  })

  it('cross-node paste copies image assets into this page before the elements appear', async () => {
    const { port } = makePort()
    let release: () => void = () => {}
    port.copyFrom.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true as const })
        }),
    )
    renderWorkspace(twoNoteDoc(), { assets: port })
    const payload = JSON.stringify({
      knovites: 'canvas-clipboard',
      version: 1,
      sourceNodeId: '01JC8ZQ4M7X2K9T5VB3N6D8RHX',
      elements: {
        e_img00001: {
          type: 'image',
          x: 0,
          y: 0,
          w: 100,
          h: 50,
          z: 'a0',
          asset: 'assets/3fa9c1d2e4b5a671.webp',
          nw: 200,
          nh: 100,
          updatedAt: '2026-12-02T10:00:00Z',
        },
      },
    })
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { files: [], getData: (type: string) => (type === 'text/plain' ? payload : '') },
    })
    act(() => {
      document.body.dispatchEvent(event)
    })
    expect(port.copyFrom).toHaveBeenCalledWith(
      '01JC8ZQ4M7X2K9T5VB3N6D8RHX',
      'assets/3fa9c1d2e4b5a671.webp',
    )
    expect(workspace()).toHaveAttribute('data-element-count', '2')
    await act(async () => {
      release()
    })
    await waitFor(() => expect(workspace()).toHaveAttribute('data-element-count', '3'))
  })

  it('read-only pages and pages without asset storage do not import', () => {
    renderWorkspace(twoNoteDoc(), { readOnly: true, assets: makePort().port })
    expect(screen.queryByTestId('canvas-image-input')).not.toBeInTheDocument()
  })
})

function liveEditorText(): string {
  return (
    document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }
  ).editor.getText()
}
