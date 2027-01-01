'use client'

import { getPaginatedQueryKey } from '@vouchington/api-client/paginated-list'
import { useReaderImpressions, type ReadingList } from '@/lib/api/client/reader-impression'

/**
 * News item list with infinite scroll
 * Accumulates pages client-side to avoid replacing content on navigation
 */

import { type ReactNode, useEffect, useState } from 'react'
import { NewsItemCard } from './news-item-card'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { NewsItemActions } from '@/components/news/news-item-actions'
import { useFeedStyle } from '@/lib/preferences/use-feed-style'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { MediaListing } from '@/lib/view-models/media-listing'
import { listedArticle } from '@/lib/view-models/listed-article'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { RSS_ITEM_HIDDEN_EVENT } from '@/lib/rss-item-modal'
import { useTranslations } from '@/lib/i18n/use-translations'
import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { InlineNewsList } from '@/components/news/inline-news-list'
import { reportedNoteOf } from '@/components/shared/reported-note'

interface NewsItemListProps {
  inline?: boolean
  impressions?: ReadingList
  data: MediaListing
  nextPageEndpoint?: string
  nextPageParams?: PaginatedListParams
  /** Modal rendered inside the nav context so it can access orderedItemIds. */
  children?: ReactNode
}

const EMPTY_PAGE_PARAMS: PaginatedListParams = {}

export function NewsItemList(props: NewsItemListProps) {
  return props.inline ? <InlineNewsList {...props} /> : <NewsItemCards {...props} />
}

function NewsItemCards({
  impressions,
  data,
  nextPageEndpoint = '',
  nextPageParams = EMPTY_PAGE_PARAMS,
  children,
}: NewsItemListProps) {
  const t = useTranslations()
  const { feedStyle } = useFeedStyle()
  const pagination = usePaginatedList(data, nextPageEndpoint, nextPageParams)
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    pagination
  const [hiddenItemIds, setHiddenItemIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    function onItemHidden(event: Event) {
      if (!(event instanceof CustomEvent) || typeof event.detail?.id !== 'string') return
      const { id } = event.detail
      setHiddenItemIds(prev => new Set<string>([...prev, id]))
    }
    window.addEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
    return () => window.removeEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
  }, [])

  const allResults = mergePageResultsById(pages)
  const allItems = mergeRecords(pages, page => page.rss_feed_items)
  const allElections = mergeRecords(pages, page => page.rss_feed_item_elections)
  const allElectionVotes = mergeRecords(pages, page => page.election_votes ?? {})
  const allThumbnailUrls = mergeRecords(pages, page => page.rss_feed_item_thumbnail_url ?? {})
  const allEmbeds = mergeRecords(pages, page => page.rss_feed_item_embeds ?? {})
  const allRelatedPostsByUrlId = mergeRecords(pages, page => page.related_posts_by_url_id ?? {})
  const allPosts = mergeRecords(pages, page => page.posts ?? {})
  const allBookmarks = mergeRecords(pages, page => page.bookmarks ?? {})
  const allUsers = mergeRecords(pages, page => page.users ?? {})
  const allHackerNewsReferences = mergeRecords(
    pages,
    page => page.rss_feed_item_hacker_news_references ?? {},
  )

  // Derived from visible results so hidden items are excluded from modal navigation.
  const visibleRows = allResults.flatMap(result => {
    const item = allItems[result.entity_id ?? result.id]
    return item && !hiddenItemIds.has(item.id) ? [{ result, item }] : []
  })
  const orderedItemIds = [...new Set(visibleRows.map(({ item }) => item.id))]

  const observeList = useReaderImpressions(
    impressions,
    'rss_feed_item',
    getPaginatedQueryKey(nextPageEndpoint, nextPageParams),
    orderedItemIds,
  )
  const canLoadMore = hasNextPage && !!nextPageEndpoint

  return (
    <RssItemNavProvider
      orderedItemIds={orderedItemIds}
      hasNextPage={canLoadMore}
      endCursor={endCursor}
      resetKey={resetKey}
      loadingMore={loadingMore}
      onLoadMore={loadMore}
      getArticle={id => {
        const page = pages.find(({ rss_feed_items }) => rss_feed_items[id])
        return page && listedArticle(page, id)
      }}
    >
      <HackerNewsReferencesProvider references={allHackerNewsReferences}>
        <InfiniteScroll
          hasNextPage={canLoadMore}
          endCursor={endCursor}
          onLoadMore={loadMore}
          loadingMore={loadingMore}
          fetchError={fetchError}
          clearError={clearError}
          resetKey={resetKey}
          itemCount={visibleRows.length}
          emptyState={
            <EmptyState
              title={t('extracted.feed.newsItemList.noNewsFound_1cb8f117')}
              description={t('extracted.feed.newsItemList.followTopicsOrSourcesToSee_48a88aa2')}
              icon='inbox'
            />
          }
        >
          <div
            ref={observeList}
            className='space-y-4'
          >
            {visibleRows.map(({ result, item }) => {
              const relatedPostIds = allRelatedPostsByUrlId[item.url.id] ?? []
              const relatedPosts = relatedPostIds.flatMap(id =>
                allPosts[id] ? [allPosts[id]] : [],
              )
              const viewerBookmarks = allBookmarks[item.id]

              return (
                <NewsItemCard
                  key={result.id}
                  item={item}
                  initialRead={viewerBookmarks?.read === true}
                  view={feedStyle}
                  thumbnailUrl={allThumbnailUrls[item.id]}
                  embed={allEmbeds[item.id]}
                  sharedByUser={result.shared_by_id ? allUsers[result.shared_by_id] : undefined}
                  sharedAt={result.shared_at}
                  shareNote={reportedNoteOf(result)}
                  footer={(modalHref, readAction) => (
                    <NewsItemActions
                      item={item}
                      election={allElections[item.id]}
                      electionVote={allElectionVotes[item.id]}
                      readAction={readAction}
                      relatedPosts={relatedPosts}
                      viewerBookmarks={viewerBookmarks}
                      leadingHref={modalHref}
                    />
                  )}
                />
              )
            })}
          </div>
        </InfiniteScroll>
        {children}
      </HackerNewsReferencesProvider>
    </RssItemNavProvider>
  )
}
