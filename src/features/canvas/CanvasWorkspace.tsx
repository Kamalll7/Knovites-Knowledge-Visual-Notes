import '@xyflow/react/dist/style.css'
import '@/features/canvas/canvas.css'
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  type Edge,
  type NodeChangeset,
  type OnNodeDrag,
  type ResizeParams,
  type XYPosition,
} from '@xyflow/react'
import { Hand, MousePointer2, Plus, Type } from 'lucide-react'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '@/app/theme-context'
import type { CanvasJson } from '@/domain/schema'
import {
  CanvasInteractionContext,
  type CanvasInteractionApi,
} from '@/features/canvas/canvas-interaction-context'
import {
  addTextElementToCanvas,
  canvasDocToFlowNodes,
  type CanvasFlowNode,
} from '@/features/canvas/canvas-model'
import {
  bringElementsForward,
  bringElementsToFront,
  deleteCanvasElements,
  duplicateCanvasElements,
  moveCanvasElements,
  nudgeCanvasElements,
  pasteCanvasElements,
  resizeImageElement,
  resizeTextElement,
  sendElementsBackward,
  sendElementsToBack,
  serializeCanvasClipboard,
  setTextElementScale,
  updateTextElementStyle,
  type CanvasClipboardPayload,
  type TextResizeMode,
  type TextStylePatch,
} from '@/features/canvas/canvas-operations'
import { CanvasImageNode, CanvasTextNode } from '@/features/canvas/CanvasNodes'
import { CanvasSelectionToolbar } from '@/features/canvas/CanvasSelectionToolbar'
import { useCanvasAutosave, type CanvasAutosaveStatus } from '@/features/canvas/useCanvasAutosave'
import {
  useCanvasShortcuts,
  type CanvasShortcutAction,
  type CanvasTool,
} from '@/features/canvas/useCanvasShortcuts'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/lib/utils'

export interface CanvasWorkspaceProps {
  readonly nodeId: string
  readonly initialDoc: CanvasJson
  readonly isHome: boolean
  readonly readOnly: boolean
  readonly onSaveDoc?: (doc: CanvasJson) => Promise<boolean>
  readonly onSaveStatusChange?: (status: CanvasAutosaveStatus) => void
}

const EMPTY_EDGES: Edge[] = []
const EMPTY_SET: ReadonlySet<string> = new Set()
const EMPTY_POSITIONS: ReadonlyMap<string, XYPosition> = new Map()
const EMPTY_SIZES: ReadonlyMap<string, { width: number; height: number }> = new Map()

const CANVAS_NODE_TYPES = {
  canvasText: CanvasTextNode,
  canvasImage: CanvasImageNode,
}

const FIT_VIEW_OPTIONS = {
  padding: 0.2,
  maxZoom: 1,
}

/** Middle mouse button pans in Select mode; left drag on empty space draws a selection box. */
const PAN_BUTTONS_SELECT = [1]

function withoutKeys<V>(
  map: ReadonlyMap<string, V>,
  keys: Iterable<string>,
): ReadonlyMap<string, V> {
  let next: Map<string, V> | null = null
  for (const key of keys) {
    if (!map.has(key)) continue
    next ??= new Map(map)
    next.delete(key)
  }
  return next ?? map
}

/**
 * Lazy-loaded React Flow freeform canvas (`FR-CVS-01`..`FR-CVS-03`, `FR-CVS-07`, `FR-TXT-08`):
 * static TipTap rendering, culling, selection, drag, resize handles, z-order, clipboard, and a
 * 400 ms debounced autosave. Gestures commit once at the end (drag stop / resize end).
 */
export function CanvasWorkspace(props: CanvasWorkspaceProps) {
  return (
    <ReactFlowProvider>
      <CanvasWorkspaceInner {...props} />
    </ReactFlowProvider>
  )
}

function CanvasWorkspaceInner({
  nodeId,
  initialDoc,
  isHome,
  readOnly,
  onSaveDoc,
  onSaveStatusChange,
}: CanvasWorkspaceProps) {
  const { resolvedTheme } = useTheme()
  const reactFlow = useReactFlow()
  const { doc, updateDoc } = useCanvasAutosave({
    nodeId,
    initialDoc,
    readOnly,
    onSaveDoc,
    onSaveStatusChange,
  })

  const [tool, setTool] = useState<CanvasTool>('select')
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(EMPTY_SET)
  const [livePositions, setLivePositions] =
    useState<ReadonlyMap<string, XYPosition>>(EMPTY_POSITIONS)
  const [liveSizes, setLiveSizes] =
    useState<ReadonlyMap<string, { width: number; height: number }>>(EMPTY_SIZES)
  const pasteCountRef = useRef(0)
  const docRef = useRef(doc)
  const selectedRef = useRef(selectedIds)
  useLayoutEffect(() => {
    docRef.current = doc
    selectedRef.current = selectedIds
  }, [doc, selectedIds])

  const baseNodes = useMemo(() => canvasDocToFlowNodes(doc), [doc])

  // Drop selection entries whose elements no longer exist (delete, undo, remote change).
  const effectiveSelected = useMemo(() => {
    let stale = false
    for (const id of selectedIds) {
      if (!(id in doc.elements)) {
        stale = true
        break
      }
    }
    return stale ? new Set([...selectedIds].filter((id) => id in doc.elements)) : selectedIds
  }, [doc, selectedIds])

  const nodes = useMemo<CanvasFlowNode[]>(() => {
    return baseNodes.map((node) => {
      const selected = effectiveSelected.has(node.id)
      const position = livePositions.get(node.id)
      const size = liveSizes.get(node.id)
      if (!selected && !position && !size) return node
      return {
        ...node,
        selected,
        position: position ?? node.position,
        style: size
          ? node.type === 'canvasImage'
            ? { width: size.width, height: size.height }
            : { width: size.width }
          : node.style,
      } as CanvasFlowNode
    })
  }, [baseNodes, effectiveSelected, livePositions, liveSizes])

  /** Single entry point for document edits (later wrapped by canvas undo/redo, `T4.7`). */
  const applyEdit = useCallback(
    (updater: (prev: CanvasJson) => CanvasJson) => {
      if (readOnly) return
      updateDoc(updater)
    },
    [readOnly, updateDoc],
  )

  const handleNodesChange = useCallback(
    (changes: NodeChangeset<CanvasFlowNode>) => {
      const selectChanges: Array<{ id: string; selected: boolean }> = []
      const positions: Array<[string, XYPosition]> = []
      const sizes: Array<[string, { width: number; height: number }]> = []
      for (const change of changes.toArray()) {
        if (change.type === 'select') {
          selectChanges.push({ id: change.id, selected: change.selected })
        } else if (
          change.type === 'position' &&
          change.position &&
          change.dragging !== false &&
          !readOnly
        ) {
          positions.push([change.id, change.position])
        } else if (
          change.type === 'dimensions' &&
          change.resizing &&
          change.dimensions &&
          !readOnly
        ) {
          sizes.push([change.id, change.dimensions])
        }
      }
      if (selectChanges.length > 0) {
        setSelectedIds((prev) => {
          const next = new Set(prev)
          for (const { id, selected } of selectChanges) {
            if (selected) next.add(id)
            else next.delete(id)
          }
          return next
        })
      }
      if (positions.length > 0) {
        setLivePositions((prev) => new Map([...prev, ...positions]))
      }
      if (sizes.length > 0) {
        setLiveSizes((prev) => new Map([...prev, ...sizes]))
      }
    },
    [readOnly],
  )

  const clearLive = useCallback((ids: Iterable<string>) => {
    const list = [...ids]
    setLivePositions((prev) => withoutKeys(prev, list))
    setLiveSizes((prev) => withoutKeys(prev, list))
  }, [])

  const handleNodeDragStop = useCallback<OnNodeDrag<CanvasFlowNode>>(
    (_event, _node, draggedNodes) => {
      const updates = draggedNodes.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }))
      applyEdit((prev) => moveCanvasElements(prev, updates))
      clearLive(updates.map((u) => u.id))
    },
    [applyEdit, clearLive],
  )

  const interactionApi = useMemo<CanvasInteractionApi>(
    () => ({
      readOnly,
      commitTextResize: (id: string, mode: TextResizeMode, params: ResizeParams) => {
        applyEdit((prev) => resizeTextElement(prev, id, { mode, ...params }))
        clearLive([id])
      },
      commitImageResize: (id: string, params: ResizeParams, lockAspectRatio: boolean) => {
        applyEdit((prev) => resizeImageElement(prev, id, params, { lockAspectRatio }))
        clearLive([id])
      },
    }),
    [applyEdit, clearLive, readOnly],
  )

  const selectOnly = useCallback((ids: ReadonlyArray<string>) => {
    setSelectedIds(new Set(ids))
  }, [])

  const createTextAt = useCallback(
    (position: XYPosition) => {
      let createdId: string | null = null
      applyEdit((prev) => {
        const result = addTextElementToCanvas(prev, {
          x: position.x,
          y: position.y,
          text: '',
        })
        createdId = result.elementId
        return result.doc
      })
      if (createdId !== null) selectOnly([createdId])
    },
    [applyEdit, selectOnly],
  )

  const handleAddTextBox = useCallback(() => {
    if (readOnly) return
    let createdId: string | null = null
    applyEdit((prev) => {
      const count = Object.keys(prev.elements).length
      const offsetX = 80 + (count % 5) * 48
      const offsetY = 80 + Math.floor(count / 5) * 48 + (count % 5) * 24
      const result = addTextElementToCanvas(prev, {
        x: offsetX,
        y: offsetY,
        text: `${en.canvas.newTextDefault} ${count + 1}`,
      })
      createdId = result.elementId
      return result.doc
    })
    if (createdId !== null) selectOnly([createdId])
  }, [applyEdit, readOnly, selectOnly])

  const selectedList = useMemo(() => [...effectiveSelected], [effectiveSelected])

  const deleteSelected = useCallback(() => {
    const ids = [...selectedRef.current]
    if (ids.length === 0) return false
    applyEdit((prev) => deleteCanvasElements(prev, ids))
    setSelectedIds(EMPTY_SET)
    return true
  }, [applyEdit])

  const duplicateSelected = useCallback(() => {
    const ids = [...selectedRef.current]
    if (ids.length === 0) return false
    let created: string[] = []
    applyEdit((prev) => {
      const result = duplicateCanvasElements(prev, ids)
      created = result.newIds
      return result.doc
    })
    selectOnly(created)
    return true
  }, [applyEdit, selectOnly])

  const pasteElements = useCallback(
    (payload: CanvasClipboardPayload) => {
      if (readOnly) return
      pasteCountRef.current += 1
      let created: string[] = []
      applyEdit((prev) => {
        const result = pasteCanvasElements(prev, payload, { offsetStep: pasteCountRef.current })
        created = result.newIds
        return result.doc
      })
      selectOnly(created)
    },
    [applyEdit, readOnly, selectOnly],
  )

  const handleShortcut = useCallback(
    (action: CanvasShortcutAction): boolean => {
      const ids = [...selectedRef.current]
      switch (action.type) {
        case 'delete':
          return deleteSelected()
        case 'duplicate':
          return duplicateSelected()
        case 'escape':
          // Always consume Escape: React Flow would otherwise *select* a focused node on Escape.
          setTool('select')
          setSelectedIds(EMPTY_SET)
          return true
        case 'nudge':
          if (ids.length === 0) return false
          applyEdit((prev) => nudgeCanvasElements(prev, ids, action.dx, action.dy))
          return true
        case 'zorder':
          if (ids.length === 0) return false
          applyEdit((prev) =>
            action.direction === 'forward'
              ? bringElementsForward(prev, ids)
              : sendElementsBackward(prev, ids),
          )
          return true
        case 'tool':
          // Image picking arrives with the image pipeline (`T4.8`).
          if (action.tool === 'image') return false
          setTool(action.tool)
          return true
      }
    },
    [applyEdit, deleteSelected, duplicateSelected],
  )

  useCanvasShortcuts(!readOnly, {
    onAction: handleShortcut,
    onCopy: () => {
      const ids = [...selectedRef.current]
      if (ids.length === 0) return null
      pasteCountRef.current = 0
      return serializeCanvasClipboard(nodeId, docRef.current, ids)
    },
    onPasteElements: pasteElements,
  })

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      if (readOnly || tool !== 'text') return
      createTextAt(reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
      setTool('select')
    },
    [createTextAt, reactFlow, readOnly, tool],
  )

  const handleDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (readOnly || tool !== 'select') return
      const target = event.target as HTMLElement
      if (!target.classList.contains('react-flow__pane')) return
      createTextAt(reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
    },
    [createTextAt, reactFlow, readOnly, tool],
  )

  const selectedElements = useMemo(
    () =>
      selectedList
        .map((id) => ({ id, element: doc.elements[id]! }))
        .filter((entry) => entry.element !== undefined),
    [doc, selectedList],
  )

  const handleStyle = useCallback(
    (patch: TextStylePatch) =>
      applyEdit((prev) => updateTextElementStyle(prev, selectedList, patch)),
    [applyEdit, selectedList],
  )

  const isEmpty = nodes.length === 0
  const handMode = tool === 'hand'

  return (
    <CanvasInteractionContext.Provider value={interactionApi}>
      <div
        data-testid="canvas-workspace"
        data-node-id={nodeId}
        data-element-count={nodes.length}
        data-tool={tool}
        data-selected-count={selectedList.length}
        className="relative flex min-h-[460px] flex-1 flex-col bg-background"
      >
        {!readOnly && !isEmpty ? (
          <div
            role="toolbar"
            aria-label={en.canvas.tools.label}
            data-testid="canvas-toolbar"
            className="absolute top-3 left-3 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-card/95 p-1 shadow-sm backdrop-blur-sm"
          >
            {(
              [
                ['select', MousePointer2, en.canvas.tools.select],
                ['hand', Hand, en.canvas.tools.hand],
                ['text', Type, en.canvas.tools.text],
              ] as const
            ).map(([id, Icon, label]) => (
              <Button
                key={id}
                type="button"
                variant="ghost"
                size="icon-sm"
                data-testid={`canvas-tool-${id}`}
                aria-label={label}
                aria-pressed={tool === id}
                title={label}
                onClick={() => setTool(id)}
                className={cn(tool === id && 'bg-primary/15 text-primary hover:bg-primary/20')}
              >
                <Icon aria-hidden="true" />
              </Button>
            ))}
            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="canvas-add-text"
              onClick={handleAddTextBox}
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{en.canvas.addText}</span>
            </Button>
          </div>
        ) : null}

        {!readOnly ? (
          <CanvasSelectionToolbar
            selected={selectedElements}
            onStyle={handleStyle}
            onResetScale={() => applyEdit((prev) => setTextElementScale(prev, selectedList, 1))}
            onBringToFront={() => applyEdit((prev) => bringElementsToFront(prev, selectedList))}
            onSendToBack={() => applyEdit((prev) => sendElementsToBack(prev, selectedList))}
            onDuplicate={duplicateSelected}
            onDelete={deleteSelected}
          />
        ) : null}

        <div
          className={cn(
            'relative h-full min-h-[460px] w-full flex-1',
            tool === 'text' && 'knovites-canvas-tool-text',
          )}
          onDoubleClick={handleDoubleClick}
        >
          <ReactFlow
            nodes={nodes}
            edges={EMPTY_EDGES}
            nodeTypes={CANVAS_NODE_TYPES}
            onNodesChange={handleNodesChange}
            onNodeDragStop={handleNodeDragStop}
            onPaneClick={handlePaneClick}
            onlyRenderVisibleElements={true}
            nodesDraggable={!readOnly && !handMode}
            nodesConnectable={false}
            elementsSelectable={!readOnly && !handMode}
            elevateNodesOnSelect={false}
            selectionOnDrag={!readOnly && !handMode}
            selectionMode={SelectionMode.Partial}
            multiSelectionKeyCode="Shift"
            deleteKeyCode={null}
            minZoom={0.1}
            maxZoom={4}
            panOnDrag={handMode || readOnly ? true : PAN_BUTTONS_SELECT}
            panOnScroll={true}
            zoomOnScroll={false}
            zoomOnPinch={true}
            zoomOnDoubleClick={false}
            forceColorMode={resolvedTheme}
            fitView={nodes.length > 0}
            fitViewOptions={FIT_VIEW_OPTIONS}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1}
              color="var(--border)"
              bgColor="var(--bg)"
            />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {isEmpty ? (
          <div
            data-testid="canvas-empty-overlay"
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6"
          >
            <div className="pointer-events-auto max-w-sm rounded-xl border border-dashed border-border bg-card/90 p-6 text-center shadow-sm backdrop-blur-sm">
              <Type className="mx-auto size-7 text-primary" aria-hidden="true" />
              <h2 className="mt-2.5 text-sm font-semibold text-foreground">
                {en.canvas.emptyTitle}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {isHome ? en.canvas.homeEmptyBody : en.canvas.emptyBody}
              </p>
              {!readOnly ? (
                <Button
                  type="button"
                  size="sm"
                  data-testid="canvas-empty-add-text"
                  onClick={handleAddTextBox}
                  className="mt-4 gap-1.5"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{en.canvas.addText}</span>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </CanvasInteractionContext.Provider>
  )
}

export default CanvasWorkspace
