import MiniSearch, { type Query } from 'minisearch'

export const SEARCH_RESULT_LIMIT = 20

/** One searchable node. `body` is the flattened canvas text. */
export interface SearchDocument {
  readonly id: string
  readonly title: string
  readonly tags: readonly string[]
  readonly type: string
  readonly body: string
}

export interface SearchIndexUpdate {
  readonly upserts: readonly SearchDocument[]
  readonly removes: readonly string[]
}

export interface SnippetPart {
  readonly text: string
  readonly match: boolean
}

export interface SearchHit {
  readonly id: string
  /** Where the body matched; absent when only the title, tags, or type did. */
  readonly snippet?: readonly SnippetPart[]
}

export interface SearchIndex {
  readonly size: number
  apply(update: SearchIndexUpdate): void
  search(query: string, limit?: number): SearchHit[]
}

/**
 * Words are runs of letters and digits. MiniSearch's default keeps symbols and tabs inside words, so
 * `stdio` would not be found in `<stdio.h>`.
 */
const NON_WORD = /[^\p{L}\p{N}\p{M}]+/u
const tokenize = (text: string) => text.split(NON_WORD).filter((term) => term.length > 0)

/** Short words and numbers must match exactly (or by prefix): one typo there is another word. */
const fuzzyFor = (term: string) => (term.length > 3 && !/^\d+$/.test(term) ? 0.2 : false)

const HEAD_FIELDS = ['title', 'tags', 'type']

/**
 * One or two letters are a prefix of thousands of words in the bodies, which is slow and useless.
 * There they must be a whole word (`rm`, `ls`); titles, tags, and types still match by prefix.
 */
function buildQuery(query: string): Query {
  return {
    combineWith: 'AND',
    queries: tokenize(query).map((term) =>
      term.length > 2
        ? term
        : {
            combineWith: 'OR',
            queries: [
              { queries: [term], fields: HEAD_FIELDS },
              { queries: [term], fields: ['body'], prefix: false },
            ],
          },
    ),
  }
}

const SNIPPET_BEFORE = 32
const SNIPPET_LENGTH = 120

/** Text around the first matching word, on one line, with every matching word marked. */
export function buildSnippet(body: string, terms: readonly string[]): SnippetPart[] | undefined {
  if (terms.length === 0) return undefined
  const words = [...terms]
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])(?:${words})(?![\\p{L}\\p{N}\\p{M}])`, 'giu')
  const first = pattern.exec(body)
  if (!first) return undefined

  let start = Math.max(0, first.index - SNIPPET_BEFORE)
  if (start > 0) {
    // Start at a word, unless that would skip past the match.
    const space = body.slice(start, first.index).search(/\s/)
    if (space >= 0) start += space + 1
  }
  const end = Math.min(body.length, Math.max(start + SNIPPET_LENGTH, first.index + first[0].length))

  const parts: SnippetPart[] = []
  const push = (raw: string, match: boolean) => {
    const text = raw.replace(/\s+/g, ' ')
    if (text.length > 0) parts.push({ text, match })
  }
  if (start > 0) push('…', false)
  let cursor = start
  pattern.lastIndex = start
  for (let hit = pattern.exec(body); hit && hit.index < end; hit = pattern.exec(body)) {
    push(body.slice(cursor, hit.index), false)
    push(hit[0], true)
    cursor = hit.index + hit[0].length
  }
  push(body.slice(cursor, Math.max(cursor, end)), false)
  if (Math.max(cursor, end) < body.length) push('…', false)
  return parts
}

/** Full-text index over nodes (`FR-SRC-01`, `FR-SRC-03`). In memory only; never written anywhere. */
export function createSearchIndex(): SearchIndex {
  const bodies = new Map<string, string>()
  const mini = new MiniSearch<SearchDocument>({
    fields: [...HEAD_FIELDS, 'body'],
    tokenize,
    extractField: (doc, field) =>
      field === 'tags' ? doc.tags.join(' ') : doc[field as Exclude<keyof SearchDocument, 'tags'>],
    searchOptions: {
      boost: { title: 5, tags: 3, body: 1 },
      prefix: true,
      fuzzy: fuzzyFor,
      combineWith: 'AND',
    },
  })

  return {
    get size() {
      return mini.documentCount
    },
    apply({ upserts, removes }) {
      for (const id of removes) {
        if (mini.has(id)) mini.discard(id)
        bodies.delete(id)
      }
      for (const doc of upserts) {
        if (mini.has(doc.id)) mini.replace(doc)
        else mini.add(doc)
        bodies.set(doc.id, doc.body)
      }
    },
    search(query, limit = SEARCH_RESULT_LIMIT) {
      return mini
        .search(buildQuery(query))
        .slice(0, limit)
        .map((result) => {
          const id = result.id as string
          const terms = Object.keys(result.match).filter((term) =>
            result.match[term]!.includes('body'),
          )
          const snippet = buildSnippet(bodies.get(id) ?? '', terms)
          return snippet ? { id, snippet } : { id }
        })
    },
  }
}
