'use client'

import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { useLinkVouches } from './use-link-vouches'
import { WebSearchResultItem } from './web-search-result-item'
import { webSearchHref, type SearchSort } from './web-search-href'
import type {
  WebSearchResponseBody,
  WebSearchResultItem as WebSearchResult,
  WebSearchScope,
} from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'

interface WebSearchListClientProps {
  initialData: WebSearchResponseBody
  query: string
  sort?: SearchSort
  scope: WebSearchScope
}

export function WebSearchListClient({ initialData, query, scope, sort }: WebSearchListClientProps) {
  const t = useTranslations()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(initialData, '/api/v1/web-search', {
      ...(sort && { sort }),
      ...(query && { query }),
      ...(scope !== 'web' && { scope }),
    })

  const seen = new Set<string>()
  const results: WebSearchResult[] = []
  for (const page of pages) {
    for (const item of page.results) {
      if (!seen.has(item.url.id)) {
        seen.add(item.url.id)
        results.push(item)
      }
    }
  }

  const linkVouch = useLinkVouches(results)

  return (
    <InfiniteScroll
      hasNextPage={hasNextPage}
      endCursor={endCursor}
      onLoadMore={loadMore}
      loadingMore={loadingMore}
      fetchError={fetchError}
      clearError={clearError}
      resetKey={resetKey}
      itemCount={results.length}
      emptyState={
        <EmptyState
          icon='search'
          title={t('extracted.webSearch.webSearchListClient.noResultsFound_7d7e3605')}
          description={
            query
              ? t('extracted.webSearch.webSearchListClient.tryADifferentSearchQuery_67989328')
              : t(
                  scope === 'following'
                    ? 'shared.webSearch.empty.following'
                    : 'shared.webSearch.empty.community',
                )
          }
        />
      }
    >
      <div className='divide-y divide-border overflow-hidden bg-card shadow-sm dark:shadow-none sm:rounded-lg'>
        <div className='px-4'>
          {results.map(result => (
            <WebSearchResultItem
              key={result.url.id}
              result={result}
              vouch={linkVouch(result)}
              returnHref={webSearchHref(scope, query, sort)}
            />
          ))}
        </div>
      </div>
    </InfiniteScroll>
  )
}
