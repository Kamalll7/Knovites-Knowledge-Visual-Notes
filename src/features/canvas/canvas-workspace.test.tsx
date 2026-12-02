import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@/app/ThemeProvider'
import {
  CANVAS_SCHEMA_VERSION,
  createEmptyCanvas,
  type CanvasJson,
  type CanvasTextElement,
} from '@/domain/schema'
import { CanvasWorkspace } from '@/features/canvas/CanvasWorkspace'
import { createPlainTextDoc } from '@/features/canvas/canvas-model'
import { sortedElementIdsByZ } from '@/features/canvas/canvas-operations'

const capturedFlowProps: Array<Record<string, unknown>> = []
const viewportState = { zoom: 1 }
const setCenterMock = vi.fn()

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
    Controls: () => <div data-testid="rf-controls" />,
    SelectionMode: { Partial: 'partial', Full: 'full' },
    ResizeControlVariant: { Handle: 'handle', Line: 'line' },
    NodeResizeControl: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    useKeyPress: () => false,
    useReactFlow: () => ({
      screenToFlowPosition: (p: { x: number; y: number }) => p,
      getViewport: () => ({ x: 0, y: 0, zoom: viewportState.zoom }),
      getInternalNode: () => ({ measured: { width: 320, height: 100 } }),
      setCenter: setCenterMock,
    }),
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
  opts: { readOnly?: boolean; onSaveDoc?: (doc: CanvasJson) => Promise<boolean> } = {},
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
