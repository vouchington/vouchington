'use client'

import type { ReactNode } from 'react'
import { getPaginatedQueryKey } from '@vouchington/api-client/paginated-list'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { useReaderImpressions, type ReadingList } from '@/lib/api/client/reader-impression'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import type { MediaListing } from '@/lib/view-models/media-listing'
import { listedArticle } from '@/lib/view-models/listed-article'
import type { NewsCommunityDiscussionTarget } from './community-discussion-types'
import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { InlineNewsItem } from './inline-news-item'
import { useInlineReadBatches } from './use-inline-read-batches'
import { useInlineReadTracking } from './use-inline-read-tracking'
import { useHiddenNewsItems } from './use-hidden-news-items'

interface InlineNewsListProps {
  data: MediaListing
  nextPageEndpoint?: string
  nextPageParams?: PaginatedListParams
  impressions?: ReadingList
  emptyState?: ReactNode
  children?: ReactNode
  modal?: ReactNode
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}
const EMPTY_PARAMS: PaginatedListParams = {}

export function InlineNewsList(props: InlineNewsListProps) {
  const viewer = useOptionalAuth()?.currentUser
  return (
    <InlineNewsPages
      key={viewer?.id ?? 'anonymous'}
      viewerId={viewer?.isSuspended ? undefined : viewer?.id}
      {...props}
    />
  )
}

function InlineNewsPages({
  viewerId,
  data,
  nextPageEndpoint = '',
  nextPageParams = EMPTY_PARAMS,
  impressions,
  emptyState,
  children,
  modal,
  communityDiscussionTarget,
}: InlineNewsListProps & { viewerId?: string }) {
  const t = useTranslations()
  const pagination = usePaginatedList(data, nextPageEndpoint, nextPageParams)
  const { marked, enqueue } = useInlineReadBatches(viewerId, data.bookmark_batch_limit)
  const observeEnd = useInlineReadTracking(!!viewerId, enqueue)
  const hiddenItemIds = useHiddenNewsItems()
  const rows = new Map<string, { page: MediaListing; result: MediaListing['results'][number] }>()
  for (const page of pagination.pages) {
    for (const result of page.results) {
      const id = result.entity_id ?? result.id
      if (!hiddenItemIds.has(id) && page.rss_feed_items[id] && !rows.has(result.id))
        rows.set(result.id, { page, result })
    }
  }
  const orderedItemIds = [
    ...new Set([...rows.values()].map(({ result }) => result.entity_id ?? result.id)),
  ]
  const observeImpressions = useReaderImpressions(
    impressions,
    'rss_feed_item',
    getPaginatedQueryKey(nextPageEndpoint, nextPageParams),
    orderedItemIds,
  )
  const hasNextPage = pagination.hasNextPage && !!nextPageEndpoint
  const { loadMore: handleLoadMore } = pagination
  return (
    <RssItemNavProvider
      orderedItemIds={orderedItemIds}
      hasNextPage={hasNextPage}
      endCursor={pagination.endCursor}
      resetKey={pagination.resetKey}
      loadingMore={pagination.loadingMore}
      onLoadMore={handleLoadMore}
      getArticle={id => {
        const page = pagination.pages.find(({ rss_feed_items }) => rss_feed_items[id])
        return page && listedArticle(page, id)
      }}
    >
      <HackerNewsReferencesProvider
        references={Object.assign(
          {},
          ...pagination.pages.map(page => page.rss_feed_item_hacker_news_references),
        )}
      >
        <InfiniteScroll
          hasNextPage={hasNextPage}
          endCursor={pagination.endCursor}
          onLoadMore={handleLoadMore}
          loadingMore={pagination.loadingMore}
          fetchError={pagination.fetchError}
          clearError={pagination.clearError}
          resetKey={pagination.resetKey}
          itemCount={rows.size}
          emptyState={
            emptyState === undefined ? (
              <EmptyState
                title={t('extracted.news.newsItemClusterList.noNewsFound_1cb8f117')}
                description={t('extracted.news.newsItemClusterList.noNewsArticlesYet_c05d40fc')}
                icon='inbox'
              />
            ) : (
              emptyState
            )
          }
        >
          <div
            ref={observeImpressions}
            className='space-y-4'
          >
            {[...rows.values()].map(({ page, result }) => (
              <InlineNewsItem
                key={result.id}
                page={page}
                result={result}
                hiddenItemIds={hiddenItemIds}
                marked={marked.has(result.entity_id ?? result.id)}
                observeEnd={observeEnd}
                communityDiscussionTarget={communityDiscussionTarget}
              />
            ))}
          </div>
        </InfiniteScroll>
        {modal === undefined ? children : modal}
      </HackerNewsReferencesProvider>
    </RssItemNavProvider>
  )
}
