'use client'

import {
  getPaginatedQueryKey,
  type PaginatedPageFetcher,
} from '@vouchington/api-client/paginated-list'
import { useReaderImpressions, type ReadingList } from '@/lib/api/client/reader-impression'

import type { ReactNode } from 'react'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { useFeedStyle } from '@/lib/preferences/use-feed-style'
import type { PaginatedListParams } from '@/hooks/use-paginated-list'
import type { MediaListing } from '@/lib/view-models/media-listing'
import { listedArticle } from '@/lib/view-models/listed-article'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { NewsItemClusterListRow } from './news-item-cluster-list-row'
import { useNewsItemClusters, type NewsItemClusterData } from './use-news-item-clusters'
import type { FeedStyle } from '@/lib/preferences/shared'
import type { NewsCommunityDiscussionTarget } from './community-discussion-types'
import { useTranslations } from '@/lib/i18n/use-translations'
import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { InlineReadingProvider } from './inline-reading-provider'
import { useOptionalAuth } from '@/lib/auth/context'

interface NewsItemClusterListProps<T extends MediaListing> {
  /** A curated list keeps its membership visible so the viewer can undo Hide. */
  keepHiddenItems?: boolean
  inline?: boolean
  impressions?: ReadingList
  data: T
  fetchPage?: PaginatedPageFetcher<T>
  manual?: boolean
  /** Interleave other cards while keeping article navigation and inline tracking in this list. */
  renderRows?: (
    pages: T[],
    clusters: NewsItemClusterData[],
    renderArticle: (cluster: NewsItemClusterData, attribution?: ReactNode) => ReactNode,
    view: FeedStyle,
  ) => ReactNode[]
  nextPageEndpoint?: string
  nextPageParams?: PaginatedListParams
  emptyState?: ReactNode
  children?: ReactNode
  modal?: ReactNode
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}

const EMPTY_PAGE_PARAMS: PaginatedListParams = {}

export function NewsItemClusterList<T extends MediaListing>(props: NewsItemClusterListProps<T>) {
  const viewerId = useOptionalAuth()?.currentUser?.id
  // Inline reading starts over for another viewer, so nothing read carries across accounts.
  return (
    <ArticleCardClusters
      key={props.inline ? (viewerId ?? 'anonymous') : 'cards'}
      {...props}
    />
  )
}

export function ArticleCardClusters<T extends MediaListing>({
  keepHiddenItems,
  fetchPage,
  renderRows,
  manual,
  inline,
  impressions,
  data,
  nextPageEndpoint = '',
  nextPageParams = EMPTY_PAGE_PARAMS,
  emptyState,
  children,
  modal,
  communityDiscussionTarget,
}: NewsItemClusterListProps<T>) {
  const t = useTranslations()
  const viewerId = useOptionalAuth()?.currentUser?.id
  const { feedStyle } = useFeedStyle()
  const news = useNewsItemClusters(
    data,
    nextPageEndpoint,
    nextPageParams,
    fetchPage,
    keepHiddenItems,
  )
  const observeList = useReaderImpressions(
    impressions,
    'rss_feed_item',
    getPaginatedQueryKey(nextPageEndpoint, nextPageParams),
    news.orderedItemIds,
  )
  const canLoadMore = news.hasNextPage && Boolean(nextPageEndpoint)
  const emptyContent =
    emptyState === undefined ? (
      <EmptyState
        title={t('extracted.news.newsItemClusterList.noNewsFound_1cb8f117')}
        description={t('extracted.news.newsItemClusterList.noNewsArticlesYet_c05d40fc')}
        icon='inbox'
      />
    ) : (
      emptyState
    )

  const renderArticle = (cluster: NewsItemClusterData, attribution?: ReactNode) => (
    <NewsItemClusterListRow
      attribution={attribution}
      key={cluster.primaryResult.id}
      allBookmarks={news.allBookmarks}
      allElectionVotes={news.allElectionVotes}
      allElections={news.allElections}
      allPosts={news.allPosts}
      allRelatedPostsByUrlId={news.allRelatedPostsByUrlId}
      allStories={news.allStories}
      allStoryPostIds={news.allStoryPostIds}
      allThumbnailUrls={news.allThumbnailUrls}
      allEmbeds={news.allEmbeds}
      allUsers={news.allUsers}
      cluster={cluster}
      communityDiscussionTarget={communityDiscussionTarget}
      expandedStoryIds={news.expandedStoryIds}
      feedStyle={feedStyle}
      onExpandedStoryIdsChange={news.handleExpandedStoryIdsChange}
      onLoadStoryMore={news.handleLoadStoryMore}
    />
  )
  const cards = renderRows
    ? renderRows(news.pages, news.visibleClusters, renderArticle, feedStyle)
    : news.visibleClusters.map(cluster => renderArticle(cluster))
  const reachedEnd = manual && news.pages.length > 1 && !canLoadMore && !news.fetchError
  const rows = (
    <div
      ref={observeList}
      className='space-y-4'
    >
      {cards}
    </div>
  )

  return (
    <RssItemNavProvider
      orderedItemIds={news.orderedItemIds}
      hasNextPage={canLoadMore}
      endCursor={news.endCursor}
      resetKey={news.resetKey}
      loadingMore={news.loadingMore}
      onLoadMore={news.handleLoadMore}
      getArticle={id =>
        listedArticle(
          {
            rss_feed_items: news.allItems,
            rss_feed_item_elections: news.allElections,
            rss_feed_item_content_html: news.allContentHtml,
            rss_feed_item_thumbnail_url: news.allThumbnailUrls,
            rss_feed_item_embeds: news.allEmbeds,
            election_votes: news.allElectionVotes,
            bookmarks: news.allBookmarks,
          },
          id,
        )
      }
    >
      <HackerNewsReferencesProvider references={news.allHackerNewsReferences}>
        <InfiniteScroll
          manual={manual}
          hasNextPage={canLoadMore}
          endCursor={news.endCursor}
          onLoadMore={news.handleLoadMore}
          loadingMore={news.loadingMore}
          fetchError={news.fetchError}
          clearError={news.clearError}
          resetKey={news.resetKey}
          itemCount={cards.length}
          emptyState={reachedEnd ? null : emptyContent}
        >
          {inline ? (
            <InlineReadingProvider
              viewerId={viewerId}
              batchLimit={data.bookmark_batch_limit}
              contentHtml={news.allContentHtml}
            >
              {rows}
            </InlineReadingProvider>
          ) : (
            rows
          )}
        </InfiniteScroll>
        {reachedEnd && (
          <p className='py-4 text-center text-sm text-muted-foreground'>{t('shared.listEnd')}</p>
        )}
        {modal === undefined ? children : modal}
      </HackerNewsReferencesProvider>
    </RssItemNavProvider>
  )
}
