import type { NodeJson, NodeLink } from '@/domain/schema'
import { compareLexicographical } from '@/domain/tree'
import { deepEqual, latest, pickSide } from '@/domain/merge/three-way'

export const NODE_CONFLICT_FIELDS = ['title', 'type', 'status', 'color', 'order'] as const
export type NodeConflictField = (typeof NODE_CONFLICT_FIELDS)[number] | 'tags' | 'links'

/** The merged node holds `mine` until the user decides. */
export interface FieldConflict {
  readonly field: NodeConflictField
  readonly mine: unknown
  readonly theirs: unknown
}

export interface NodeMergeResult {
  readonly node: NodeJson
  readonly conflicts: readonly FieldConflict[]
}

const MAX_TAGS = 20
const MAX_LINKS = 100

function mergeTags(
  base: readonly string[],
  mine: readonly string[],
  theirs: readonly string[],
): string[] {
  const kept = mine.filter((tag) => theirs.includes(tag) || !base.includes(tag))
  return [...kept, ...theirs.filter((tag) => !mine.includes(tag) && !base.includes(tag))]
}

function mergeLinks(
  base: readonly NodeLink[],
  mine: readonly NodeLink[],
  theirs: readonly NodeLink[],
): { links: NodeLink[]; theirs: NodeLink[] | null } {
  const to = (links: readonly NodeLink[], id: string) => links.filter((link) => link.to === id)
  const targets = new Set([...mine, ...theirs].map((link) => link.to))
  const links: NodeLink[] = []
  const alternative: NodeLink[] = []
  let conflict = false
  for (const id of targets) {
    const [b, m, t] = [to(base, id), to(mine, id), to(theirs, id)]
    const side = pickSide(b, m, t)
    if (side === null) conflict = true
    links.push(...(side === 'theirs' ? t : m))
    alternative.push(...(side === 'mine' ? m : t))
  }
  return { links, theirs: conflict ? alternative : null }
}

/** Three-way merge per field (`FR-CNF-01`). `base: null` means there is no common version. */
export function mergeNode(
  base: NodeJson | null,
  mine: NodeJson,
  theirs: NodeJson,
): NodeMergeResult {
  if (deepEqual(mine, base)) return { node: theirs, conflicts: [] }
  if (deepEqual(theirs, base)) return { node: mine, conflicts: [] }

  const conflicts: FieldConflict[] = []
  const node: NodeJson = {
    ...mine,
    createdAt:
      compareLexicographical(mine.createdAt, theirs.createdAt) <= 0
        ? mine.createdAt
        : theirs.createdAt,
    updatedAt: latest(mine.updatedAt, theirs.updatedAt),
  }
  const mergeField = <K extends (typeof NODE_CONFLICT_FIELDS)[number]>(field: K) => {
    const side = pickSide<NodeJson[K] | undefined>(base?.[field], mine[field], theirs[field])
    if (side === 'theirs') node[field] = theirs[field]
    if (side === null) conflicts.push({ field, mine: mine[field], theirs: theirs[field] })
  }
  NODE_CONFLICT_FIELDS.forEach((field) => mergeField(field))

  const tagSide = pickSide<string[] | undefined>(base?.tags, mine.tags, theirs.tags)
  const tags = mergeTags(base?.tags ?? [], mine.tags, theirs.tags)
  if (tagSide !== null) node.tags = tagSide === 'mine' ? mine.tags : theirs.tags
  else if (tags.length <= MAX_TAGS) node.tags = tags
  // Dropping some tags to fit the limit would lose them silently.
  else conflicts.push({ field: 'tags', mine: mine.tags, theirs: theirs.tags })

  const linkSide = pickSide<NodeLink[] | undefined>(base?.links, mine.links, theirs.links)
  const links = mergeLinks(base?.links ?? [], mine.links, theirs.links)
  if (linkSide !== null) node.links = linkSide === 'mine' ? mine.links : theirs.links
  else if (links.links.length > MAX_LINKS || (links.theirs?.length ?? 0) > MAX_LINKS) {
    conflicts.push({ field: 'links', mine: mine.links, theirs: theirs.links })
  } else {
    node.links = links.links
    if (links.theirs) conflicts.push({ field: 'links', mine: links.links, theirs: links.theirs })
  }
  return { node, conflicts }
}
