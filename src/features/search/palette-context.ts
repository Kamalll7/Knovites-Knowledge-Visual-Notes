import { VIRTUAL_ROOT_ID, type TreeState } from '@/domain/tree'

export const MAP_PATH = '/'

/** ID of the node whose page is open, `null` on the map, in settings, and for unknown nodes. */
export function resolveOpenPageId(pathname: string, tree: TreeState): string | null {
  if (pathname === '/home') return VIRTUAL_ROOT_ID
  const match = /^\/n\/([^/]+)$/.exec(pathname)
  if (!match) return null
  let id: string
  try {
    id = decodeURIComponent(match[1]!)
  } catch {
    return null
  }
  return id === VIRTUAL_ROOT_ID || tree.nodes[id] ? id : null
}
