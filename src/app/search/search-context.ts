import { createContext, useContext, useEffect, useState } from 'react'
import type { SearchService } from '@/app/search/search-service'
import type { SearchHit } from '@/domain/search'

export const SearchContext = createContext<SearchService | null>(null)

const NO_HITS: readonly SearchHit[] = []

/**
 * Hits for the query being typed. While a newer query is running the previous hits stay (no
 * flicker) and `pending` is true; answers that arrive late are dropped.
 */
export function useNodeSearch(query: string): {
  readonly hits: readonly SearchHit[]
  readonly pending: boolean
} {
  const service = useContext(SearchContext)
  if (!service) throw new Error('useNodeSearch must be used inside SearchContext')
  const trimmed = query.trim()
  const [answer, setAnswer] = useState<{ query: string; hits: readonly SearchHit[] }>({
    query: '',
    hits: NO_HITS,
  })

  useEffect(() => {
    if (trimmed.length === 0) return
    let current = true
    const done = (hits: readonly SearchHit[]) => {
      if (current) setAnswer({ query: trimmed, hits })
    }
    service.search(trimmed).then(done, () => done(NO_HITS))
    return () => {
      current = false
    }
  }, [service, trimmed])

  if (trimmed.length === 0) return { hits: NO_HITS, pending: false }
  return { hits: answer.hits, pending: answer.query !== trimmed }
}
