import type { NodeLink, NodeStatus, NodeType } from '@/domain/schema'

export type NodePageActionResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string }

export interface NodeMetaPatch {
  readonly type?: NodeType
  readonly status?: NodeStatus
  readonly tags?: readonly string[]
}

/** Tree edits offered by the node page (`FR-PAGE-01`), bridged from the store by the app layer. */
export interface NodePageActions {
  readonly rename: (title: string) => Promise<NodePageActionResult>
  readonly updateMeta: (patch: NodeMetaPatch) => Promise<NodePageActionResult>
  readonly addChild: (title: string, type: NodeType) => Promise<NodePageActionResult>
  readonly addLink: (to: string, label: string) => Promise<NodePageActionResult>
  readonly removeLink: (link: NodeLink) => Promise<NodePageActionResult>
}

export const NODE_TITLE_MAX = 200
export const NODE_TAGS_MAX = 20
export const NODE_LINKS_MAX = 100
export const LINK_LABEL_MAX = 80

/** Types offered in Phase 1 (`lab` exists in the schema but has no UI yet). */
export const NODE_TYPE_OPTIONS = ['category', 'concept', 'technique', 'challenge'] as const
export const NODE_STATUS_OPTIONS = ['none', 'learning', 'practiced', 'mastered'] as const

export const STATUS_BADGE_CLASSES: Readonly<Record<NodeStatus, string>> = {
  none: 'bg-secondary text-muted-foreground',
  learning: 'bg-[var(--status-learning-bg)] text-[var(--status-learning)]',
  practiced: 'bg-[var(--status-practiced-bg)] text-[var(--status-practiced)]',
  mastered: 'bg-[var(--status-mastered-bg)] text-[var(--status-mastered)]',
}
