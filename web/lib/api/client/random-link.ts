import type { WebSearchResultItem } from '@/types/api-responses'
import { clientApi } from './instance'

export function getRandomLink(scope: 'community' | 'following', query: string, previous?: string) {
  return clientApi.get<{ result: WebSearchResultItem | null }>('/api/v1/web-search/random', {
    searchParams: { scope, ...(query && { query }), ...(previous && { previous }) },
  })
}
