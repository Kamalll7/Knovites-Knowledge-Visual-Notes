import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import type { AssetOperationResult, LoadedPageCanvas } from '@/app/store'
import { useToast } from '@/app/toast-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { createEmptyCanvas, type CanvasJson } from '@/domain/schema'
// Type-only imports: the canvas feature itself stays in the lazy chunk.
import type { CanvasAssetPort, CanvasAssetResult } from '@/features/canvas/canvas-assets'
import type { CanvasNotice } from '@/features/canvas/CanvasWorkspace'
import { NodePageCanvasSkeleton, NodePageShell } from '@/features/page/NodePageShell'
import { resolveNodePageView, type NodePageSaveStatus } from '@/features/page/page-helpers'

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
  const { notify } = useToast()

  const view = useMemo(
    () => resolveNodePageView({ tree, rootHome, hydrated, rawNodeId }),
    [tree, rootHome, hydrated, rawNodeId],
  )

  const [loadedState, setLoadedState] = useState<{
    readonly nodeId: string
    readonly result: LoadedPageCanvas
  } | null>(null)
  const [canvasSaveStatus, setCanvasSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  )

  const shouldLoadFromStorage = view.kind === 'home' || view.kind === 'node'
  const activeNodeId = shouldLoadFromStorage ? view.nodeId : null

  useEffect(() => {
    if (activeNodeId === null) return
    let cancelled = false

    void loadPageCanvas(activeNodeId)
      .then((result) => {
        if (cancelled) return
        setLoadedState({ nodeId: activeNodeId, result })
        setCanvasSaveStatus('idle')
      })
      .catch(() => {
        if (cancelled) return
        setLoadedState({
          nodeId: activeNodeId,
          result: {
            nodeId: activeNodeId,
            exists: false,
            doc: createEmptyCanvas(),
            corrupt: false,
          },
        })
        setCanvasSaveStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [activeNodeId, loadPageCanvas])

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
    async (nextDoc: CanvasJson): Promise<boolean> => {
      if (activeNodeId === null || isReadOnly) return false
      const result = await savePageCanvas(activeNodeId, nextDoc)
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
          isHome={view.kind === 'home'}
          readOnly={isReadOnly}
          onSaveDoc={handleSaveDoc}
          onSaveStatusChange={setCanvasSaveStatus}
          assets={assetPort ?? readOnlyAssetPort}
          onNotify={handleNotify}
        />
      </Suspense>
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
    />
  )
}
