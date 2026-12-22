export { flattenCanvasText, flattenDocText } from '@/domain/search/flatten-text'
// Types only: the index itself (and MiniSearch) is imported from `search-index` by the worker and
// the inline fallback, so it stays out of the initial bundle.
export type {
  SearchDocument,
  SearchHit,
  SearchIndex,
  SearchIndexUpdate,
  SnippetPart,
} from '@/domain/search/search-index'
