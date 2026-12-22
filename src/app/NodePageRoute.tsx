import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import type { AssetOperationResult, LoadedPageCanvas, StoreOperationResult } from '@/app/store'
import { useToast } from '@/app/toast-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { createEmptyCanvas, type CanvasJson } from '@/domain/schema'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { computeBacklinks, type TreeNode } from '@/domain/tree'
// Type-only imports: the canvas feature itself stays in the lazy chunk.
import type { CanvasAssetPort, CanvasAssetResult } from '@/features/canvas/canvas-assets'
import type { CanvasNotice } from '@/features/canvas/CanvasWorkspace'
import type { NodePageActions } from '@/features/page/node-page-actions'
import { NodePageCanvasSkeleton, NodePageShell } from '@/features/page/NodePageShell'
import {
  latestTimestamp,
  resolveNodePageView,
  type NodePageSaveStatus,
} from '@/features/page/page-helpers'

const LazyCanvasWorkspace = lazy(() => import('@/features/canvas/CanvasWorkspace'))

export interface NodePageRouteProps {
  readonly forcedNodeId?: string
}

/**
 * App-layer route composer (`FR-PAGE`) bridging `useWorkspaceStore`, `features/page/NodePageShell`,
 * and lazy-loaded `features/canvas/CanvasWorkspace` without cross-feature imports.
 */
export function NodePageRoute({ forcedNodeId }: NodePageRouteProps = {}) {
  const { nodeId: routeNodeId } = useParams<{ nodeId: string }>()
  const rawNodeId = forcedNodeId ?? routeNodeId ?? ''

  const hydrated = useWorkspaceStore((s) => s.hydrated)
  const tree = useWorkspaceStore((s) => s.tree)
  const rootHome = useWorkspaceStore((s) => s.rootHome)
  const isReadOnlyTab = useWorkspaceStore((s) => s.isReadOnlyTab)
  const storageError = useWorkspaceStore((s) => s.storageError)
  const loadPageCanvas = useWorkspaceStore((s) => s.loadPageCanvas)
  const savePageCanvas = useWorkspaceStore((s) => s.savePageCanvas)
  const loadPageAsset = useWorkspaceStore((s) => s.loadPageAsset)
  const savePageAsset = useWorkspaceStore((s) => s.savePageAsset)
  const copyPageAsset = useWorkspaceStore((s) => s.copyPageAsset)
  const createNode = useWorkspaceStore((s) => s.createNode)
  const renameNode = useWorkspaceStore((s) => s.renameNode)
  const updateNodeMeta = useWorkspaceStore((s) => s.updateNodeMeta)
  const addNodeLink = useWorkspaceStore((s) => s.addNodeLink)
  const removeNodeLink = useWorkspaceStore((s) => s.removeNodeLink)
  const canvasCrossLinks = useWorkspaceStore((s) => s.canvasCrossLinks)
  const { notify } = useToast()

  const view = useMemo(
    () => resolveNodePageView({ tree, rootHome, hydrated, rawNodeId }),
    [tree, rootHome, hydrated, rawNodeId],
  )

  const canvasRevision = useWorkspaceStore((s) => s.canvasRevisions[rawNodeId] ?? 0)
  const registerPageFlush = useWorkspaceStore((s) => s.registerPageFlush)
  const [loadFailedFor, setLoadFailedFor] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const [loadedState, setLoadedState] = useState<{
    readonly nodeId: string
    readonly result: LoadedPageCanvas
  } | null>(null)
  const [canvasSaveStatus, setCanvasSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  )

  const [savedDoc, setSavedDoc] = useState<{ nodeId: string; doc: CanvasJson } | null>(null)

  const shouldLoadFromStorage = view.kind === 'home' || view.kind === 'node'
  const activeNodeId = shouldLoadFromStorage ? view.nodeId : null

  useEffect(() => {
    if (activeNodeId === null) return
    let cancelled = false

    void loadPageCanvas(activeNodeId)
      .then((result) => {
        if (cancelled) return
        setLoadedState({ nodeId: activeNodeId, result })
        setLoadFailedFor(null)
        setCanvasSaveStatus('idle')
      })
      .catch(() => {
        if (!cancelled) setLoadFailedFor(activeNodeId)
      })

    return () => {
      cancelled = true
    }
    // A new revision is a version from GitHub: load it, and the open canvas merges it in.
  }, [activeNodeId, canvasRevision, loadAttempt, loadPageCanvas])

  useEffect(() => {
    return () => {
      // Never reuse this copy: edits made since are only in storage. Going back to this node before
      // the next one has loaded would otherwise reopen the old content, and saving would keep it.
      setLoadedState(null)
    }
  }, [activeNodeId])

  const loadedCanvas =
    activeNodeId !== null && loadedState?.nodeId === activeNodeId ? loadedState.result : null

  const targetCorrupt =
    (view.kind === 'home' || view.kind === 'node') &&
    (view.target.corrupt || Boolean(loadedCanvas?.corrupt))
  const targetNewerSchema =
    view.kind === 'home' || view.kind === 'node'
      ? (view.target.newerSchemaVersion ?? loadedCanvas?.newerSchemaVersion)
      : undefined

  const isReadOnly =
    view.kind === 'sample' ||
    isReadOnlyTab ||
    storageError !== null ||
    targetCorrupt ||
    targetNewerSchema !== undefined

  const handleSaveDoc = useCallback(
    async (nextDoc: CanvasJson, revision: number): Promise<boolean | 'stale'> => {
      if (activeNodeId === null || isReadOnly) return false
      const result = await savePageCanvas(activeNodeId, nextDoc, revision)
      if (result.ok) setSavedDoc({ nodeId: activeNodeId, doc: nextDoc })
      else if (result.reason === 'stale_canvas') return 'stale'
      return result.ok
    },
    [activeNodeId, isReadOnly, savePageCanvas],
  )

  // Image assets of the open page (`FR-IMG`), bridged from the store to the canvas feature.
  const assetPort = useMemo<CanvasAssetPort | undefined>(() => {
    if (activeNodeId === null || isReadOnly) return undefined
    const toResult = (result: AssetOperationResult): CanvasAssetResult =>
      result.ok ? { ok: true } : { ok: false, message: result.message }
    return {
      load: (path) => loadPageAsset(activeNodeId, path),
      save: async (path, blob) => toResult(await savePageAsset(activeNodeId, path, blob)),
      copyFrom: async (sourceNodeId, path) =>
        toResult(await copyPageAsset(sourceNodeId, activeNodeId, path)),
    }
  }, [activeNodeId, copyPageAsset, isReadOnly, loadPageAsset, savePageAsset])

  // Read-only pages still display their images.
  const readOnlyAssetPort = useMemo<CanvasAssetPort | undefined>(() => {
    if (activeNodeId === null || !isReadOnly) return undefined
    const refused = async (): Promise<CanvasAssetResult> => ({
      ok: false,
      message: 'This page is read-only.',
    })
    return { load: (path) => loadPageAsset(activeNodeId, path), save: refused, copyFrom: refused }
  }, [activeNodeId, isReadOnly, loadPageAsset])

  const handleNotify = useCallback(
    (notice: CanvasNotice) => {
      notify({ title: notice.title, description: notice.description, variant: notice.variant })
    },
    [notify],
  )

  const saveStatus: NodePageSaveStatus = isReadOnly
    ? 'readonly'
    : canvasSaveStatus !== 'idle'
      ? canvasSaveStatus
      : view.kind === 'home' && loadedCanvas !== null && !loadedCanvas.exists
        ? 'lazy-empty'
        : 'idle'

  const childNodes = useMemo<readonly TreeNode[]>(() => {
    const ids =
      view.kind === 'home' ? tree.rootIds : view.kind === 'node' ? view.node.childrenIds : []
    return ids.flatMap((id) => tree.nodes[id] ?? [])
  }, [tree, view])

  const backlinks = useMemo(
    () => (activeNodeId === null ? [] : computeBacklinks(tree, canvasCrossLinks, activeNodeId)),
    [activeNodeId, canvasCrossLinks, tree],
  )

  const canvasUpdatedAt = useMemo(() => {
    const doc = savedDoc?.nodeId === activeNodeId ? savedDoc.doc : loadedCanvas?.doc
    return latestTimestamp(Object.values(doc?.elements ?? {}).map((el) => el.updatedAt))
  }, [activeNodeId, loadedCanvas, savedDoc])

  // Home has no editable metadata; adding a top-level node does not touch its canvas file, so an
  // unreadable Home canvas does not block it.
  const canAddChild =
    view.kind === 'home'
      ? !isReadOnlyTab && storageError === null
      : view.kind === 'node' && !isReadOnly
  const canEditMeta = view.kind === 'node' && !isReadOnly
  const actions = useMemo<Partial<NodePageActions>>(() => {
    if (activeNodeId === null) return {}
    const nodeId = activeNodeId
    const toResult = (result: StoreOperationResult) =>
      result.ok ? ({ ok: true } as const) : ({ ok: false, message: result.message } as const)
    return {
      ...(canEditMeta
        ? {
            rename: async (title) => toResult(await renameNode({ nodeId, title })),
            updateMeta: async (patch) => toResult(await updateNodeMeta({ nodeId, ...patch })),
            addLink: async (to, label) =>
              toResult(await addNodeLink({ nodeId, to, ...(label ? { label } : {}) })),
            removeLink: async (link) => toResult(await removeNodeLink({ nodeId, ...link })),
          }
        : {}),
      ...(canAddChild
        ? {
            addChild: async (title, type) =>
              toResult(
                await createNode({ title, type, parentId: view.kind === 'home' ? null : nodeId }),
              ),
          }
        : {}),
    }
  }, [
    activeNodeId,
    addNodeLink,
    canAddChild,
    canEditMeta,
    createNode,
    removeNodeLink,
    renameNode,
    updateNodeMeta,
    view.kind,
  ])

  const sampleDoc = useMemo(() => createEmptyCanvas(), [])

  const canvasSlot =
    view.kind === 'sample' ? (
      <Suspense fallback={<NodePageCanvasSkeleton />}>
        <LazyCanvasWorkspace
          key={view.nodeId}
          nodeId={view.nodeId}
          initialDoc={sampleDoc}
          isHome={false}
          readOnly={true}
        />
      </Suspense>
    ) : activeNodeId !== null && loadedCanvas !== null ? (
      <Suspense fallback={<NodePageCanvasSkeleton />}>
        <LazyCanvasWorkspace
          key={activeNodeId}
          nodeId={activeNodeId}
          initialDoc={loadedCanvas.doc}
          revision={loadedCanvas.revision}
          onRegisterFlush={registerPageFlush}
          isHome={view.kind === 'home'}
          readOnly={isReadOnly}
          onSaveDoc={handleSaveDoc}
          onSaveStatusChange={setCanvasSaveStatus}
          assets={assetPort ?? readOnlyAssetPort}
          onNotify={handleNotify}
        />
      </Suspense>
    ) : loadFailedFor !== null && loadFailedFor === activeNodeId ? (
      <div
        role="alert"
        data-testid="canvas-load-failed"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <p className="text-sm font-medium">{en.nodePage.loadFailedTitle}</p>
        <p className="text-muted-foreground max-w-sm text-sm">{en.nodePage.loadFailedBody}</p>
        <Button size="sm" variant="outline" onClick={() => setLoadAttempt((n) => n + 1)}>
          {en.nodePage.retry}
        </Button>
      </div>
    ) : (
      <NodePageCanvasSkeleton />
    )

  return (
    <NodePageShell
      view={view}
      homeTitle={rootHome.title}
      saveStatus={saveStatus}
      corrupt={targetCorrupt}
      newerSchemaVersion={targetNewerSchema}
      canvasSlot={canvasSlot}
      canvasUpdatedAt={canvasUpdatedAt}
      tree={tree}
      backlinks={backlinks}
      childNodes={childNodes}
      actions={actions}
    />
  )
}
