import { getCurrentUser } from '@/lib/auth/get-current-user'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { getRssFeedItems } from '@/lib/api/server'
import { NewsItemList } from '@/components/feed/news-item-list'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { NewsFilters } from '@/components/news/news-filters'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { FeedViewToggle } from '@/components/feed/feed-view-toggle'
import { FilterBar } from '@/components/shared/filter-bar'
import { isInlineNewsReading } from '@/lib/preferences/news-reading-view'
import { readerPageSize } from '@/lib/reader-page-size'

export async function renderTopicNewsPage({
  stream,
  id,
  topicId,
  pathname,
  searchParams,
}: {
  stream?: boolean
  id: string
  topicId?: string
  pathname: string
  searchParams: Record<string, string | string[] | undefined>
}) {
  const translations = getTranslations()
  const inline = isInlineNewsReading(searchParams)
  const q = typeof searchParams.q === 'string' ? searchParams.q : undefined
  const queryParams = {
    category_topic: id,
    ...(q ? { q } : {}),
    ...(searchParams.unread === '1' ? { read: false } : {}),
    limit: readerPageSize(inline),
  }
  const request = getRssFeedItems({ searchParams: queryParams }).catch((err: unknown) => {
    const message = getListSearchErrorMessage(err)
    if (!message) throw err
    return { error: message }
  })

  const viewerRequest = stream ? getCurrentUser() : null
  // Also covers a failure before translations resolve; a signed-out section reports its own.
  observeSectionRequest(request, 'topic-news', viewerRequest ?? Promise.resolve(null))
  const [t, currentUser] = await Promise.all([translations, viewerRequest])
  const modal = (
    <RssFeedItemModal
      pathname={pathname}
      searchParams={searchParams}
    />
  )
  return (
    <div className='space-y-4'>
      <RecentlyViewedAside />
      <FilterBar viewToggle={<FeedViewToggle inline={inline} />}>
        <NewsFilters searchKind='news' />
      </FilterBar>
      {await renderStreamedSection(!!stream && !!currentUser, request, t, dataResult =>
        isListSearchErrorResult(dataResult) ? (
          <>
            <ListSearchError
              t={t}
              message={dataResult.error}
            />
            {modal}
          </>
        ) : (
          <NewsItemList
            impressions={{ list_kind: 'topic_news', list_id: topicId }}
            data={projectMediaListing(dataResult, inline)}
            inline={inline}
            nextPageEndpoint='/api/v1/rss-feed-items'
            nextPageParams={queryParams}
          >
            {modal}
          </NewsItemList>
        ),
      )}
    </div>
  )
}
