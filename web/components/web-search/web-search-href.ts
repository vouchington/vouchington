import type { WebSearchScope } from '@/types/api-responses'

export function parseWebSearchScope(value: string | string[] | undefined): WebSearchScope {
  return value === 'community' || value === 'following' ? value : 'web'
}

export function webSearchHref(scope: WebSearchScope, query?: string): string {
  const params = new URLSearchParams()
  if (scope !== 'web') params.set('scope', scope)
  if (query) params.set('query', query)
  const search = params.toString()
  return search ? `/web-search?${search}` : '/web-search'
}
