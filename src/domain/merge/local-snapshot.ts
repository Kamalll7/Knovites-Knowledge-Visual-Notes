import type { NodeJson, SchemaIssue } from '@/domain/schema'

/** How a file of the local workspace relates to the last synced commit. */
interface Synced {
  /** Blob SHA of this file in the last synced commit, `null` if it was never there. */
  readonly baseSha: string | null
  readonly dirty: boolean
}

interface Readable {
  readonly raw: string
  readonly corrupt: boolean
  readonly corruptErrors?: SchemaIssue[]
  readonly newerSchemaVersion?: number
  /**
   * The file on GitHub is not valid while this one has local edits. It keeps the edits and is not
   * pushed, because an invalid remote file must never be overwritten (`FR-SYNC-09`).
   */
  readonly remoteInvalid?: boolean
}

export interface LocalNode extends Synced, Readable {
  readonly id: string
  readonly path: string
  readonly parentId: string | null
  /** Folder in the last synced commit. */
  readonly basePath: string | null
  readonly meta: NodeJson
  readonly extraFiles: readonly string[]
  readonly hasCanvas: boolean
}

export interface LocalCanvas extends Synced, Readable {
  readonly nodeId: string
  readonly path: string
  readonly basePath: string | null
  /** `false` until the content is downloaded; `raw` is empty until then (`FR-SYNC-02`). */
  readonly loaded: boolean
}

export interface LocalAsset {
  readonly nodeId: string
  /** `assets/<file>` */
  readonly path: string
  readonly sha: string | null
  /** Full path in the last synced commit. */
  readonly basePath: string | null
  readonly dirty: boolean
  readonly hasBytes: boolean
}

/** Everything the merge needs to know about local data, without asset bytes. */
export interface LocalSnapshot {
  readonly nodes: readonly LocalNode[]
  readonly canvases: readonly LocalCanvas[]
  readonly assets: readonly LocalAsset[]
  /** Files of deleted nodes that the next push removes. */
  readonly pendingDeletes: ReadonlySet<string>
  readonly rootExtraFiles: readonly string[]
}
