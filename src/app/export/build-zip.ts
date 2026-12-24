import { KNOVITES_META_FILE } from '@/domain/schema'
import { serializeKnovitesJson } from '@/domain/serialize'
import {
  listExportFiles,
  loadCachedBlobs,
  readAssetBytes,
  type ExportFile,
  type KnovitesDatabase,
} from '@/storage'
import { GitHubError } from '@/sync/github-client'

const PARALLEL_DOWNLOADS = 6

export interface ExportResult {
  readonly blob: Blob
  readonly files: number
  /** Files that exist only on GitHub and could not be downloaded, so they are not in the zip. */
  readonly missing: readonly string[]
}

export interface ExportOptions {
  readonly db: KnovitesDatabase
  readonly now: Date
  /** Gets a file by its blob SHA; `null` without a connection. */
  readonly download: ((sha: string) => Promise<Uint8Array>) | null
  readonly onProgress?: (progress: { done: number; total: number }) => void
}

/** Packs the whole knowledge base with the same structure as the repository (`FR-EXP-01`). */
export async function buildExportZip(options: ExportOptions): Promise<ExportResult> {
  const { db, now, onProgress } = options
  let { download } = options
  // Loaded on demand: most visits never export.
  const { Zip, ZipDeflate, ZipPassThrough, strToU8 } = await import('fflate')

  const load = async (file: ExportFile): Promise<Uint8Array | null> => {
    if (file.kind === 'text') return strToU8(file.text)
    if (file.kind === 'asset') return readAssetBytes(db, file.nodeId, file.assetPath)
    const cached = (await loadCachedBlobs(db, [file.sha])).get(file.sha)
    if (cached !== undefined) return strToU8(cached)
    if (!download) return null
    try {
      return await download(file.sha)
    } catch (error) {
      // The client has already retried. Asking for every other file would only take minutes.
      if (!(error instanceof GitHubError && error.kind === 'not-found')) download = null
      return null
    }
  }

  const chunks: BlobPart[] = []
  let failure: Error | null = null
  const zip = new Zip((error, chunk) => {
    if (error) failure = error
    // A copy backed by a plain ArrayBuffer, which is what `Blob` accepts.
    else chunks.push(new Uint8Array(chunk))
  })
  const add = (path: string, bytes: Uint8Array, compress: boolean) => {
    const entry = compress ? new ZipDeflate(path) : new ZipPassThrough(path)
    entry.mtime = now
    zip.add(entry)
    entry.push(bytes, true)
  }

  const files = await listExportFiles(db)
  const missing: string[] = []
  let written = 0
  let hasMeta = false
  for (let i = 0; i < files.length; i += PARALLEL_DOWNLOADS) {
    const batch = files.slice(i, i + PARALLEL_DOWNLOADS)
    const contents = await Promise.all(batch.map(load))
    for (const [index, file] of batch.entries()) {
      const bytes = contents[index]
      if (!bytes) {
        if (file.path !== KNOVITES_META_FILE) missing.push(file.path)
        continue
      }
      if (file.path === KNOVITES_META_FILE) hasMeta = true
      // Images are compressed already.
      add(file.path, bytes, /\.(json|md|txt)$/i.test(file.path))
      written += 1
    }
    onProgress?.({ done: Math.min(i + batch.length, files.length), total: files.length })
  }
  if (!hasMeta) {
    const createdAt = now.toISOString().replace(/\.\d+Z$/, 'Z')
    const meta = serializeKnovitesJson({ schema: 1, title: 'Knovites', createdAt })
    add(KNOVITES_META_FILE, strToU8(meta), true)
    written += 1
  }
  zip.end()
  if (failure) throw failure
  return { blob: new Blob(chunks, { type: 'application/zip' }), files: written, missing }
}
