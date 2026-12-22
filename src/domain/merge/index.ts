export type {
  LocalAsset,
  LocalCanvas,
  LocalNode,
  LocalSnapshot,
} from '@/domain/merge/local-snapshot'
export {
  mergeCanvas,
  type CanvasMergeResult,
  type ElementConflict,
} from '@/domain/merge/merge-canvas'
export { mergeNode, type FieldConflict, type NodeConflictField } from '@/domain/merge/merge-node'
export {
  mergeWorkspace,
  type MergeConflict,
  type MergeLogCode,
  type MergeLogEntry,
  type MergeWorkspaceInput,
  type MergeWorkspaceResult,
  type MergedWorkspace,
} from '@/domain/merge/merge-workspace'
export { scanRepo, type RepoFiles, type RepoFolder, type RepoScan } from '@/domain/merge/scan-repo'
export { applyConflictToCanvas, type ConflictChoice } from '@/domain/merge/resolve'
