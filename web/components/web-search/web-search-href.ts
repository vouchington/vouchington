import type { WebSearchScope } from '@/types/api-responses'

export function parseWebSearchScope(value: string | string[] | undefined): WebSearchScope {
  return value === 'community' || value === 'following' ? value : 'web'
}

export type SearchSort = 'trusted' | 'most_vouched'
export function parseSearchSort(scope: WebSearchScope, value: unknown): SearchSort | undefined {
  if (scope === 'web') return value === 'trusted' ? value : undefined
  return value === 'most_vouched' ? value : undefined
}

export function webSearchHref(scope: WebSearchScope, query?: string, sort?: string): string {
  const params = new URLSearchParams()
  if (scope !== 'web') params.set('scope', scope)
  if (query) params.set('query', query)
  const order = parseSearchSort(scope, sort)
  if (order) params.set('sort', order)
  const search = params.toString()
  return search ? `/web-search?${search}` : '/web-search'
}
