import type { PushSnapshot } from '@/storage'

const MAX_SUBJECT = 72
const MAX_LISTED_PATHS = 20

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Example: `knovites: update ret2win, add 2 images` (`FR-SYNC-03` step 6). */
export function buildCommitMessage(
  written: readonly string[],
  deleted: readonly string[],
  base: ReadonlyMap<string, string>,
  titles: PushSnapshot['titles'],
): string {
  const folderOf = (path: string) =>
    path === 'canvas.json' ? '' : path.replace(/\/(node|canvas)\.json$/, '')
  const isNote = (path: string) => /(^|\/)(node|canvas)\.json$/.test(path)
  const isNew = (folder: string) => folder !== '' && !base.has(`${folder}/node.json`)

  const folders = [...new Set(written.filter(isNote).map(folderOf))]
  const removed = deleted
    .filter((path) => path.endsWith('/node.json'))
    .map(folderOf)
    // A moved note is written at its new place, so it is not a deletion.
    .filter((folder) => !folders.some((other) => isNew(other) && slug(other) === slug(folder)))
  const images = written.filter((path) => /(^|\/)assets\//.test(path) && !base.has(path))

  const name = (folder: string) => (folder === '' ? 'Home' : (titles.get(folder) ?? slug(folder)))
  const describe = (verb: string, list: readonly string[]) =>
    list.length === 0
      ? []
      : [`${verb} ${list.length === 1 ? name(list[0]!) : plural(list.length, 'note')}`]
  const parts = [
    ...describe('add', folders.filter(isNew)),
    ...describe(
      'update',
      folders.filter((folder) => !isNew(folder)),
    ),
    ...describe('delete', removed),
    ...(images.length > 0 ? [`add ${plural(images.length, 'image')}`] : []),
  ]
  const subject = `knovites: ${parts.join(', ') || 'update files'}`.replace(/\s+/g, ' ')
  const chars = [...subject]
  const paths = [...[...written].sort(), ...deleted.map((path) => `${path} (deleted)`)]
  const rest = paths.length - MAX_LISTED_PATHS
  return [
    chars.length > MAX_SUBJECT ? `${chars.slice(0, MAX_SUBJECT - 1).join('')}…` : subject,
    '',
    ...paths.slice(0, MAX_LISTED_PATHS).map((path) => `- ${path}`),
    ...(rest > 0 ? [`- and ${rest} more`] : []),
  ].join('\n')
}

function slug(folder: string): string {
  return folder.slice(folder.lastIndexOf('/') + 1)
}
