/**
 * "Back to map" focuses the node the user came from (`FR-PAGE-03`). Carried as router location state
 * so the map URL stays clean and the choice survives a reload.
 */
export interface MapFocusState {
  readonly focusNodeId: string
}

export function buildMapFocusState(nodeId: string): MapFocusState {
  return { focusNodeId: nodeId }
}

/** Reads untyped location state; anything unexpected means "no requested focus". */
export function readMapFocusState(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null
  const id = (state as Partial<MapFocusState>).focusNodeId
  return typeof id === 'string' && id.length > 0 ? id : null
}
