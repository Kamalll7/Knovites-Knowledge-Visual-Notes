import { Suspense, lazy, useEffect, useState } from 'react'
import { useWorkspaceStore } from '@/app/workspace-context'
import type { CanvasElement, CanvasImageElement } from '@/domain/schema'
import { en } from '@/i18n/en'

const TextPreview = lazy(async () => {
  try {
    const [{ CanvasTextSurface }] = await Promise.all([
      import('@/features/canvas/CanvasNodes'),
      import('@/features/canvas/canvas.css'),
      import('@/features/canvas/canvas-font-faces'),
    ])
    return { default: CanvasTextSurface }
  } catch {
    // The canvas code could not be downloaded. The decision itself does not need it.
    return { default: () => <span className="text-xs">{en.conflicts.previewUnavailable}</span> }
  }
})

const PREVIEW_WIDTH = 260

function ImagePreview({ nodeId, element }: { nodeId: string; element: CanvasImageElement }) {
  const loadPageAsset = useWorkspaceStore((s) => s.loadPageAsset)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let current: string | null = null
    let cancelled = false
    loadPageAsset(nodeId, element.asset).then(
      (blob) => {
        if (!blob || cancelled) return
        current = URL.createObjectURL(blob)
        setUrl(current)
      },
      () => {},
    )
    return () => {
      cancelled = true
      if (current) URL.revokeObjectURL(current)
    }
  }, [element.asset, loadPageAsset, nodeId])
  if (!url) return <span className="text-xs text-muted-foreground">{en.conflicts.image}</span>
  return (
    <img
      src={url}
      alt={element.alt ?? en.conflicts.image}
      className="max-h-32 max-w-full rounded-sm object-contain"
    />
  )
}

/** Renders one version of a canvas element as it looks on the page (`FR-CNF-02`). */
export function ConflictElementPreview({
  nodeId,
  element,
}: {
  readonly nodeId: string
  readonly element: CanvasElement
}) {
  if (element.type === 'image') return <ImagePreview nodeId={nodeId} element={element} />
  return (
    <Suspense fallback={null}>
      {/* Not interactive: links inside a preview must not take the user away from the dialog. */}
      <div inert className="max-h-32 overflow-hidden">
        <TextPreview
          elementId="preview"
          element={{ ...element, w: Math.min(element.w, PREVIEW_WIDTH), textScale: 1 }}
        />
      </div>
    </Suspense>
  )
}
