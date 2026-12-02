import { createContext, useContext } from 'react'
import type { ResizeParams } from '@xyflow/react'
import type { TextResizeMode } from '@/features/canvas/canvas-operations'

/**
 * Stable callbacks that canvas node components use to commit a finished gesture (`T4.3`, `FR-CVS-03`).
 * Live previews stay local to the node; only the final value reaches the `CanvasJson` document so a
 * whole gesture is a single autosave (and later a single undo step, `FR-CVS-06`).
 */
export interface CanvasInteractionApi {
  readonly readOnly: boolean
  readonly commitTextResize: (id: string, mode: TextResizeMode, params: ResizeParams) => void
  readonly commitImageResize: (id: string, params: ResizeParams, lockAspectRatio: boolean) => void
}

const READ_ONLY_API: CanvasInteractionApi = {
  readOnly: true,
  commitTextResize: () => {},
  commitImageResize: () => {},
}

export const CanvasInteractionContext = createContext<CanvasInteractionApi>(READ_ONLY_API)

export function useCanvasInteraction(): CanvasInteractionApi {
  return useContext(CanvasInteractionContext)
}
