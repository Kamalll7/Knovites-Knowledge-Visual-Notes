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
    useReactFlow: () => ({ screenToFlowPosition: (p: { x: number; y: number }) => p }),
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
