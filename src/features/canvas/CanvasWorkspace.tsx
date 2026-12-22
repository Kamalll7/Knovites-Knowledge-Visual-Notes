import '@xyflow/react/dist/style.css'
import '@/features/canvas/canvas-font-faces'
import '@/features/canvas/canvas.css'
import {
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useReactFlowStoreApi,
  ViewportPortal,
  type Edge,
  type FitViewOptions,
  type NodeChangeset,
  type NodeMouseHandler,
  type OnNodeDrag,
  type ResizeParams,
  type XYPosition,
} from '@xyflow/react'
import { Grip, Hand, ImagePlus, MousePointer2, Plus, Type } from 'lucide-react'
import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCanvasGridPreference } from '@/app/canvas-preferences'
import { useTheme } from '@/app/theme-context'
import type { CanvasJson, CanvasTextElement, TipTapDoc } from '@/domain/schema'
import type { ImageRejectReason } from '@/domain/image/image-input'
import { ActiveTextEditor } from '@/features/canvas/ActiveTextEditor'
import {
  AssetUrlCache,
  CanvasAssetContext,
  type CanvasAssetPort,
} from '@/features/canvas/canvas-assets'
import {
  EMPTY_CANVAS_HISTORY,
  pushCanvasHistory,
  redoCanvasHistory,
  undoCanvasHistory,
  type CanvasHistory,
} from '@/features/canvas/canvas-history'
import {
  CanvasInteractionContext,
  type CanvasInteractionApi,
} from '@/features/canvas/canvas-interaction-context'
import {
  DEFAULT_TEXT_BOX_WIDTH,
  addTextElementToCanvas,
  canvasDocToFlowNodes,
  decorateFlowNodes,
  updateTextElementContent,
  type CanvasFlowNode,
  type NodeSize,
} from '@/features/canvas/canvas-model'
import {
  bringElementsForward,
  bringElementsToFront,
  deleteCanvasElements,
  duplicateCanvasElements,
  moveCanvasElements,
  nudgeCanvasElements,
  addImageElements,
  pasteCanvasElements,
  type ImportedImage,
  resizeImageElement,
  resizeTextElement,
  sendElementsBackward,
  sendElementsToBack,
  serializeCanvasClipboard,
  setTextElementScale,
  toggleTextElementsMark,
  updateTextElementStyle,
  type CanvasClipboardPayload,
  TEXT_RESIZE_POLICY,
  type TextResizeMode,
  type TextStylePatch,
} from '@/features/canvas/canvas-operations'
import { processImageFile } from '@/features/canvas/image-pipeline'
import { CanvasImageNode, CanvasTextNode, CanvasTextSurface } from '@/features/canvas/CanvasNodes'
import { CanvasSelectionToolbar } from '@/features/canvas/CanvasSelectionToolbar'
import { FloatingTextToolbar } from '@/features/canvas/TextFormatToolbar'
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
  /** A new document with another `revision` came from outside and is merged into this page. */
  readonly initialDoc: CanvasJson
  readonly revision?: number
  readonly isHome: boolean
  readonly readOnly: boolean
  readonly onSaveDoc?: (doc: CanvasJson, revision: number) => Promise<boolean | 'stale'>
  /** Hands out the autosave flush, so that a sync includes the latest edits. */
  readonly onRegisterFlush?: (flush: () => Promise<void>) => () => void
  readonly onSaveStatusChange?: (status: CanvasAutosaveStatus) => void
  /** Image asset access for this page (`FR-IMG`); without it images cannot be imported. */
  readonly assets?: CanvasAssetPort
  /** User-facing notices (rejected images, storage failures), shown by the app as toasts. */
  readonly onNotify?: (notice: CanvasNotice) => void
}

export interface CanvasNotice {
  readonly title: string
  readonly description?: string
  readonly variant: 'warning' | 'error'
}

type ImagePlacement = {
  readonly anchor: XYPosition
  readonly align: 'center' | 'top-left'
}

/** Accepted by the picker; the pipeline still validates real content by magic bytes. */
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'
/** Gap between an edited text box and an image pasted while editing it (`FR-IMG-01`). */
const IMAGE_BESIDE_GAP = 24

const EMPTY_EDGES: Edge[] = []
const EMPTY_SET: ReadonlySet<string> = new Set()
const EMPTY_POSITIONS: ReadonlyMap<string, XYPosition> = new Map()
const EMPTY_SIZES: ReadonlyMap<string, NodeSize> = new Map()

const CANVAS_NODE_TYPES = {
  canvasText: CanvasTextNode,
  canvasImage: CanvasImageNode,
}

/**
 * Room for the toolbar (top) and the zoom controls (left). React Flow 13 reads plain numbers as
 * pixels, so `0.2` would mean no padding at all.
 */
const FIT_VIEW_OPTIONS: FitViewOptions = {
  padding: { top: '64px', right: '32px', bottom: '32px', left: '60px' },
  maxZoom: 1,
}

/** Owner decision 2026-11-27: entering edit below this zoom zooms in to it and centers the box. */
export const EDIT_MIN_ZOOM = 0.7

/** Elements that do not end the edit session when pressed (`FR-CVS-04` "click outside"). */
function isInsideEditChrome(target: EventTarget | null, editingId: string): boolean {
  if (!(target instanceof Element)) return false
  return (
    target.closest(
      `.knovites-editing-layer, [data-testid="canvas-format-toolbar-anchor"], [data-radix-popper-content-wrapper], .react-flow__node[data-id="${editingId}"]`,
    ) !== null
  )
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** A Text-tool drag narrower than this (screen px) counts as a click: default width. */
const TEXT_DRAG_MIN_PX = 24
/** Cascade step when "Add text" would land exactly on an existing box. */
const ADD_TEXT_CASCADE = 24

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
  revision,
  isHome,
  readOnly,
  onSaveDoc,
  onRegisterFlush,
  onSaveStatusChange,
  assets,
  onNotify,
}: CanvasWorkspaceProps) {
  const { resolvedTheme } = useTheme()
  const { gridVisible, toggleGrid } = useCanvasGridPreference()
  const reactFlow = useReactFlow()
  const { optionsStore } = useReactFlowStoreApi()
  const externalChangeRef = useRef<(next: CanvasJson) => void>(() => {})
  const handleExternalChange = useCallback(
    (next: CanvasJson) => externalChangeRef.current(next),
    [],
  )
  const { doc, updateDoc, flush } = useCanvasAutosave({
    nodeId,
    initialDoc,
    revision,
    onExternalChange: handleExternalChange,
    readOnly,
    onSaveDoc,
    onSaveStatusChange,
  })

  const [tool, setTool] = useState<CanvasTool>('select')
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(EMPTY_SET)
  const [livePositions, setLivePositions] =
    useState<ReadonlyMap<string, XYPosition>>(EMPTY_POSITIONS)
  const [liveSizes, setLiveSizes] = useState<ReadonlyMap<string, NodeSize>>(EMPTY_SIZES)
  const [measured, setMeasured] = useState<ReadonlyMap<string, NodeSize>>(EMPTY_SIZES)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null)
  const pasteCountRef = useRef(0)
  const [importing, setImporting] = useState(0)
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const dropTargetRef = useRef<HTMLDivElement | null>(null)
  const lastPointerRef = useRef<XYPosition | null>(null)
  const pressPointRef = useRef<XYPosition | null>(null)
  const mountedRef = useRef(true)
  const onNotifyRef = useRef(onNotify)
  const canImport = !readOnly && assets !== undefined
  const assetCache = useMemo(() => new AssetUrlCache(assets ?? null), [assets])
  const docRef = useRef(doc)
  const selectedRef = useRef(selectedIds)
  const editingRef = useRef<string | null>(null)

  // The edit session ends by itself when its element disappears (delete, undo, remote change).
  const editingElement: CanvasTextElement | null = useMemo(() => {
    if (readOnly || editingId === null) return null
    const el = doc.elements[editingId]
    return el?.type === 'text' ? el : null
  }, [doc, editingId, readOnly])
  const activeEditingId = editingElement ? editingId : null

  useLayoutEffect(() => {
    docRef.current = doc
    selectedRef.current = selectedIds
    editingRef.current = activeEditingId
  }, [doc, selectedIds, activeEditingId])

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

  const nodes = useMemo<CanvasFlowNode[]>(
    () =>
      decorateFlowNodes(baseNodes, {
        selected: effectiveSelected,
        positions: livePositions,
        sizes: liveSizes,
        measured,
        editingId: activeEditingId,
      }),
    [activeEditingId, baseNodes, effectiveSelected, livePositions, liveSizes, measured],
  )

  /**
   * Canvas undo/redo (`FR-CVS-06`): in-memory snapshots, never persisted. One call to `applyEdit`
   * is one step (a gesture commits once at its end); an edit session is recorded as one step when
   * it ends, while ProseMirror owns undo inside the editor.
   */
  const historyRef = useRef<CanvasHistory>(EMPTY_CANVAS_HISTORY)
  const sessionStartRef = useRef<CanvasJson | null>(null)

  const pushStep = useCallback((before: CanvasJson) => {
    historyRef.current = pushCanvasHistory(historyRef.current, before)
  }, [])

  /** Records the running edit session (if it changed anything) as one step. */
  const commitSession = useCallback(
    (current: CanvasJson) => {
      const start = sessionStartRef.current
      if (start !== null && start !== current) pushStep(start)
    },
    [pushStep],
  )

  /** Single entry point for document edits; `record: false` is only for live editor content. */
  const applyEdit = useCallback(
    (updater: (prev: CanvasJson) => CanvasJson, options?: { readonly record?: boolean }) => {
      if (readOnly) return
      const record = options?.record ?? true
      updateDoc((prev) => {
        const next = updater(prev)
        if (next === prev) return prev
        if (record) {
          // A canvas edit during an edit session (e.g. dragging by the grip) first closes the
          // session's pending typing as its own step, then records itself.
          commitSession(prev)
          pushStep(prev)
          if (sessionStartRef.current !== null) sessionStartRef.current = next
        }
        // Keep the ref current for callers that act in the same tick (e.g. create → edit).
        docRef.current = next
        return next
      })
    },
    [commitSession, pushStep, readOnly, updateDoc],
  )

  // Edit sessions start when a box enters edit mode and end when it leaves (or disappears).
  useLayoutEffect(() => {
    if (activeEditingId === null) return
    sessionStartRef.current = docRef.current
    return () => {
      commitSession(docRef.current)
      sessionStartRef.current = null
    }
  }, [activeEditingId, commitSession])

  useEffect(() => {
    externalChangeRef.current = (next) => {
      const editing = editingRef.current
      const before = editing === null ? undefined : docRef.current.elements[editing]
      const after = editing === null ? undefined : next.elements[editing]
      // Older snapshots do not contain the incoming change, so undoing to them would remove it.
      historyRef.current = EMPTY_CANVAS_HISTORY
      if (sessionStartRef.current !== null) sessionStartRef.current = next
      docRef.current = next
      // The open editor would write its old text back over the incoming one.
      if (
        before?.type === 'text' &&
        after?.type === 'text' &&
        JSON.stringify(before.content) !== JSON.stringify(after.content)
      ) {
        setEditingId(null)
      }
    }
  }, [])

  useEffect(() => onRegisterFlush?.(flush), [flush, onRegisterFlush])

  const stepHistory = useCallback(
    (direction: 'undo' | 'redo'): boolean => {
      if (readOnly) return false
      const move =
        direction === 'undo'
          ? undoCanvasHistory(historyRef.current, docRef.current)
          : redoCanvasHistory(historyRef.current, docRef.current)
      if (!move) return false
      historyRef.current = move.history
      setLivePositions(EMPTY_POSITIONS)
      setLiveSizes(EMPTY_SIZES)
      docRef.current = move.doc
      updateDoc(() => move.doc)
      return true
    },
    [readOnly, updateDoc],
  )

  const handleNodesChange = useCallback(
    (changes: NodeChangeset<CanvasFlowNode>) => {
      const selectChanges: Array<{ id: string; selected: boolean }> = []
      const positions: Array<[string, XYPosition]> = []
      const sizes: Array<[string, NodeSize]> = []
      const measures: Array<[string, NodeSize]> = []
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
        } else if (change.type === 'dimensions' && change.dimensions) {
          if (change.resizing) {
            if (!readOnly) sizes.push([change.id, change.dimensions])
          } else {
            measures.push([change.id, change.dimensions])
          }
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
      if (measures.length > 0) {
        setMeasured((prev) => {
          let next: Map<string, NodeSize> | null = null
          for (const [id, size] of measures) {
            const old = prev.get(id)
            if (old && old.width === size.width && old.height === size.height) continue
            next ??= new Map(prev)
            next.set(id, size)
          }
          return next ?? prev
        })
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

  const exitEdit = useCallback(() => {
    setEditingId(null)
  }, [])

  /** Enters text edit mode (`FR-CVS-04`); zooms in to `EDIT_MIN_ZOOM` when the view is smaller. */
  const enterEdit = useCallback(
    (id: string, element?: CanvasTextElement) => {
      if (readOnly) return
      const el = element ?? docRef.current.elements[id]
      if (!el || el.type !== 'text') return
      setSelectedIds(new Set([id]))
      setTool('select')
      setEditingId(id)
      // React Flow keeps a group rectangle above the nodes after a box selection; over an edited box
      // it would swallow clicks. It is (re)activated right after `onSelectionEnd`, hence the delay.
      queueMicrotask(() => optionsStore.setState({ nodesSelectionActive: false }))
      const { zoom } = reactFlow.getViewport()
      if (zoom < EDIT_MIN_ZOOM) {
        const scale = el.textScale ?? 1
        const height = reactFlow.getInternalNode(id)?.measured.height ?? 0
        void reactFlow.setCenter(el.x + (el.w * scale) / 2, el.y + height / 2, {
          zoom: EDIT_MIN_ZOOM,
          duration: prefersReducedMotion() ? 0 : 200,
        })
      }
    },
    [optionsStore, reactFlow, readOnly],
  )

  const handleEditorContent = useCallback(
    (content: TipTapDoc) => {
      const id = editingRef.current
      if (id === null) return
      applyEdit((prev) => updateTextElementContent(prev, id, content), { record: false })
    },
    [applyEdit],
  )

  // Click outside the edited box (and its toolbar/popovers) ends the session.
  useEffect(() => {
    if (activeEditingId === null) return
    const handlePointerDown = (event: PointerEvent) => {
      if (!isInsideEditChrome(event.target, activeEditingId)) exitEdit()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [activeEditingId, exitEdit])

  const handleNodeDoubleClick = useCallback<NodeMouseHandler<CanvasFlowNode>>(
    (_event, node) => {
      if (node.type === 'canvasText' && tool === 'select') enterEdit(node.id)
    },
    [enterEdit, tool],
  )

  const createTextAt = useCallback(
    (position: XYPosition, width?: number) => {
      let created: { id: string; element: CanvasTextElement } | null = null
      applyEdit((prev) => {
        const result = addTextElementToCanvas(prev, {
          x: position.x,
          y: position.y,
          ...(width === undefined ? {} : { w: width }),
          text: '',
        })
        const element = result.doc.elements[result.elementId]
        if (element?.type === 'text') created = { id: result.elementId, element }
        return result.doc
      })
      const made = created as { id: string; element: CanvasTextElement } | null
      if (made) enterEdit(made.id, made.element)
    },
    [applyEdit, enterEdit],
  )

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

  useEffect(() => {
    onNotifyRef.current = onNotify
  })

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      assetCache.dispose()
    }
  }, [assetCache])

  const notify = useCallback((notice: CanvasNotice) => onNotifyRef.current?.(notice), [])

  const pasteElements = useCallback(
    (payload: CanvasClipboardPayload) => {
      if (readOnly) return
      const apply = () => {
        pasteCountRef.current += 1
        let created: string[] = []
        applyEdit((prev) => {
          const result = pasteCanvasElements(prev, payload, { offsetStep: pasteCountRef.current })
          created = result.newIds
          return result.doc
        })
        selectOnly(created)
      }
      const foreignAssets =
        payload.sourceNodeId === nodeId || !assets
          ? []
          : [
              ...new Set(
                Object.values(payload.elements).flatMap((el) =>
                  el.type === 'image' ? [el.asset] : [],
                ),
              ),
            ]
      if (foreignAssets.length === 0) {
        apply()
        return
      }
      // Cross-node paste: copy the image blobs into this page first (`data-format.md` §5.6).
      setImporting((n) => n + 1)
      void Promise.all(
        foreignAssets.map((path) =>
          assets!
            .copyFrom(payload.sourceNodeId, path)
            .catch(() => ({ ok: false as const, message: '' })),
        ),
      ).then((results) => {
        if (!mountedRef.current) return
        setImporting((n) => n - 1)
        results.forEach((result, index) => {
          if (result.ok) void assetCache.load(foreignAssets[index]!, { retry: true })
        })
        apply()
        if (results.some((result) => !result.ok)) {
          notify({
            title: en.canvas.image.copyFailedTitle,
            description: en.canvas.image.copyFailedBody,
            variant: 'warning',
          })
        }
      })
    },
    [applyEdit, assetCache, assets, nodeId, notify, readOnly, selectOnly],
  )

  /** Viewport center in flow coordinates (picker, or paste without a pointer over the canvas). */
  const centerPlacement = useCallback((): ImagePlacement => {
    const rect = dropTargetRef.current?.getBoundingClientRect()
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
    const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
    return { anchor: reactFlow.screenToFlowPosition({ x, y }), align: 'center' }
  }, [reactFlow])

  /** "Add text": a new box in the middle of the current view, ready to type (`FR-CVS-02`). */
  const handleAddTextBox = useCallback(() => {
    const { anchor } = centerPlacement()
    const position = {
      x: Math.round(anchor.x - DEFAULT_TEXT_BOX_WIDTH / 2),
      y: Math.round(anchor.y),
    }
    const taken = Object.values(docRef.current.elements)
    while (taken.some((el) => el.x === position.x && el.y === position.y)) {
      position.x += ADD_TEXT_CASCADE
      position.y += ADD_TEXT_CASCADE
    }
    createTextAt(position)
  }, [centerPlacement, createTextAt])

  /** Fits the whole content (`Shift+1`, `FR-CVS-01`); same view as the Controls fit button. */
  const fitContent = useCallback(() => {
    if (Object.keys(docRef.current.elements).length === 0) return false
    void reactFlow.fitView({ ...FIT_VIEW_OPTIONS, duration: prefersReducedMotion() ? 0 : 200 })
    return true
  }, [reactFlow])

  /** Paste goes to the pointer, or beside the edited box while editing (`FR-IMG-01`). */
  const pastePlacement = useCallback((): ImagePlacement => {
    const editing = editingRef.current
    const el = editing !== null ? docRef.current.elements[editing] : undefined
    if (el?.type === 'text') {
      return {
        anchor: { x: el.x + el.w * (el.textScale ?? 1) + IMAGE_BESIDE_GAP, y: el.y },
        align: 'top-left',
      }
    }
    const pointer = lastPointerRef.current
    return pointer
      ? { anchor: reactFlow.screenToFlowPosition(pointer), align: 'center' }
      : centerPlacement()
  }, [centerPlacement, reactFlow])

  /**
   * Imports image files (`FR-IMG-01`..`FR-IMG-03`): each file goes through the pipeline and is
   * stored before the elements are added together as one undo step.
   */
  const importImages = useCallback(
    async (files: ReadonlyArray<File>, placement: ImagePlacement) => {
      if (!canImport || files.length === 0) return
      setImporting((n) => n + 1)
      const added: ImportedImage[] = []
      const rejected: ImageRejectReason[] = []
      let largeGif = false
      let saveError: string | null = null
      try {
        for (const file of files) {
          const result = await processImageFile(file)
          if (!result.ok) {
            rejected.push(result.reason)
            continue
          }
          const saved = await assets!.save(result.image.path, result.image.blob)
          if (!saved.ok) {
            saveError = saved.message
            continue
          }
          assetCache.prime(result.image.path, result.image.blob)
          if (result.image.warning === 'large_gif') largeGif = true
          added.push({ asset: result.image.path, nw: result.image.nw, nh: result.image.nh })
        }
      } finally {
        if (mountedRef.current) setImporting((n) => n - 1)
      }
      if (!mountedRef.current) return
      if (added.length > 0) {
        let created: string[] = []
        applyEdit((prev) => {
          const result = addImageElements(prev, added, placement)
          created = result.newIds
          return result.doc
        })
        if (editingRef.current === null) selectOnly(created)
      }
      if (rejected.length > 0) {
        notify({
          title: en.canvas.image.rejectedTitle(rejected.length),
          description: [...new Set(rejected)].map((r) => en.canvas.image.rejected[r]).join(' '),
          variant: 'error',
        })
      }
      if (saveError !== null) {
        notify({ title: en.canvas.image.saveFailedTitle, description: saveError, variant: 'error' })
      }
      if (largeGif) {
        notify({
          title: en.canvas.image.largeGifTitle,
          description: en.canvas.image.largeGifBody,
          variant: 'warning',
        })
      }
    },
    [applyEdit, assetCache, assets, canImport, notify, selectOnly],
  )

  const openImagePicker = useCallback(() => {
    if (!canImport) return false
    imageInputRef.current?.click()
    return true
  }, [canImport])

  const handleImageInput = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? [])
      event.target.value = ''
      void importImages(files, centerPlacement())
    },
    [centerPlacement, importImages],
  )

  const handleDragOver = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (!canImport || !Array.from(event.dataTransfer.types).includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    [canImport],
  )

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      const files = Array.from(event.dataTransfer.files ?? [])
      if (!canImport || files.length === 0) return
      event.preventDefault()
      const anchor = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
      void importImages(files, { anchor, align: 'center' })
    },
    [canImport, importImages, reactFlow],
  )

  const handlePasteImages = useCallback(
    (files: File[]) => {
      void importImages(files, pastePlacement())
    },
    [importImages, pastePlacement],
  )

  const handleShortcut = useCallback(
    (action: CanvasShortcutAction): boolean => {
      const ids = [...selectedRef.current]
      if (editingRef.current !== null) {
        // Focus left the editor (e.g. after a toolbar click): only Escape acts, ending the session.
        if (action.type !== 'escape') return false
        exitEdit()
        return true
      }
      switch (action.type) {
        case 'edit': {
          if (ids.length !== 1) return false
          const el = docRef.current.elements[ids[0]!]
          if (el?.type !== 'text') return false
          enterEdit(ids[0]!, el)
          return true
        }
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
        case 'format':
          if (!ids.some((id) => docRef.current.elements[id]?.type === 'text')) return false
          applyEdit((prev) => toggleTextElementsMark(prev, ids, action.mark))
          return true
        case 'fit':
          return fitContent()
        case 'undo':
        case 'redo':
          return stepHistory(action.type)
        case 'tool':
          if (action.tool === 'image') return openImagePicker()
          setTool(action.tool)
          return true
      }
    },
    [
      applyEdit,
      deleteSelected,
      duplicateSelected,
      enterEdit,
      exitEdit,
      fitContent,
      openImagePicker,
      stepHistory,
    ],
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
    onPasteFiles: canImport ? handlePasteImages : undefined,
  })

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      if (readOnly || tool !== 'text') return
      createTextAt(reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
      setTool('select')
    },
    [createTextAt, reactFlow, readOnly, tool],
  )

  /** Text tool drag: React Flow draws the rectangle; its top-left and width become the box. */
  const handleSelectionEnd = useCallback(
    (event: React.MouseEvent) => {
      const press = pressPointRef.current
      if (readOnly || tool !== 'text' || press === null) return
      const wide = Math.abs(event.clientX - press.x) >= TEXT_DRAG_MIN_PX
      const left = wide ? Math.min(event.clientX, press.x) : press.x
      const start = reactFlow.screenToFlowPosition({
        x: left,
        y: Math.min(event.clientY, press.y),
      })
      const { zoom } = reactFlow.getViewport()
      const width = Math.min(
        TEXT_RESIZE_POLICY.maxW,
        Math.max(TEXT_RESIZE_POLICY.minW, Math.abs(event.clientX - press.x) / zoom),
      )
      createTextAt(start, wide ? width : undefined)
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
      <CanvasAssetContext.Provider value={assetCache}>
        <div
          data-testid="canvas-workspace"
          data-node-id={nodeId}
          data-element-count={nodes.length}
          data-tool={tool}
          data-selected-count={selectedList.length}
          data-editing-id={activeEditingId ?? undefined}
          data-importing={importing}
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
              {canImport ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  data-testid="canvas-tool-image"
                  aria-label={en.canvas.tools.image}
                  title={en.canvas.tools.image}
                  onClick={openImagePicker}
                >
                  <ImagePlus aria-hidden="true" />
                </Button>
              ) : null}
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

          {!readOnly && activeEditingId === null ? (
            <CanvasSelectionToolbar
              selected={selectedElements}
              onStyle={handleStyle}
              onToggleMark={(mark) =>
                applyEdit((prev) => toggleTextElementsMark(prev, selectedList, mark))
              }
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
            ref={dropTargetRef}
            data-testid="canvas-drop-target"
            onDoubleClick={handleDoubleClick}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onPointerDownCapture={(event) => {
              pressPointRef.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerMove={(event) => {
              lastPointerRef.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerLeave={() => {
              lastPointerRef.current = null
            }}
          >
            <ReactFlow
              nodes={nodes}
              edges={EMPTY_EDGES}
              nodeTypes={CANVAS_NODE_TYPES}
              onNodesChange={handleNodesChange}
              onNodeDragStop={handleNodeDragStop}
              onNodeDoubleClick={handleNodeDoubleClick}
              onPaneClick={handlePaneClick}
              onSelectionEnd={handleSelectionEnd}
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
              {gridVisible ? (
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={1}
                  color="var(--border)"
                  bgColor="var(--bg)"
                />
              ) : null}
              <Controls showInteractive={false} fitViewOptions={FIT_VIEW_OPTIONS}>
                <ControlButton
                  data-testid="canvas-grid-toggle"
                  aria-label={en.canvas.grid}
                  aria-pressed={gridVisible}
                  title={en.canvas.grid}
                  onClick={toggleGrid}
                  className={cn(!gridVisible && 'opacity-50')}
                >
                  <Grip className="fill-none!" aria-hidden="true" />
                </ControlButton>
              </Controls>
              {editingElement && activeEditingId ? (
                <ViewportPortal>
                  <div
                    data-testid="canvas-editing-layer"
                    className="knovites-editing-layer nodrag nopan nowheel"
                    style={{
                      transform: `translate(${livePositions.get(activeEditingId)?.x ?? editingElement.x}px, ${livePositions.get(activeEditingId)?.y ?? editingElement.y}px)`,
                      zIndex: 1000,
                    }}
                  >
                    <CanvasTextSurface
                      elementId={activeEditingId}
                      element={editingElement}
                      mode="editing"
                      body={
                        <ActiveTextEditor
                          key={activeEditingId}
                          elementId={activeEditingId}
                          initialDoc={editingElement.content}
                          onChange={handleEditorContent}
                          onExit={exitEdit}
                          onEditorChange={setActiveEditor}
                          onPasteImages={canImport ? handlePasteImages : undefined}
                        />
                      }
                    />
                  </div>
                </ViewportPortal>
              ) : null}
            </ReactFlow>
            {editingElement && activeEditingId && activeEditor ? (
              <FloatingTextToolbar
                elementId={activeEditingId}
                editor={activeEditor}
                textScale={editingElement.textScale ?? 1}
                position={livePositions.get(activeEditingId) ?? editingElement}
                visualWidth={editingElement.w * (editingElement.textScale ?? 1)}
              />
            ) : null}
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
                {canImport ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="canvas-empty-add-image"
                    onClick={openImagePicker}
                    className="mt-4 ml-2 gap-1.5"
                  >
                    <ImagePlus className="size-3.5" aria-hidden="true" />
                    <span>{en.canvas.addImage}</span>
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          {canImport ? (
            <input
              ref={imageInputRef}
              type="file"
              accept={IMAGE_ACCEPT}
              multiple
              hidden
              tabIndex={-1}
              data-testid="canvas-image-input"
              onChange={handleImageInput}
            />
          ) : null}
        </div>
      </CanvasAssetContext.Provider>
    </CanvasInteractionContext.Provider>
  )
}

export default CanvasWorkspace
