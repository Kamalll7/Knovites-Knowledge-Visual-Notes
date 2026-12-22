import type { SearchWorkerRequest, SearchWorkerResponse } from '@/app/search/search-backend'
import { createSearchIndex } from '@/domain/search/search-index'

const index = createSearchIndex()

self.addEventListener('message', (event: MessageEvent<SearchWorkerRequest>) => {
  const message = event.data
  if (message.type === 'update') {
    index.apply(message.update)
    return
  }
  const response: SearchWorkerResponse = {
    requestId: message.requestId,
    hits: index.search(message.query),
  }
  self.postMessage(response)
})
