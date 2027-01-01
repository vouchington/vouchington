import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { getRssFeedItems } from '@/lib/api/server'
import { NewsItemList } from '@/components/feed/news-item-list'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { UnreadFilter } from '@/components/shared/unread-filter'
import { FeedViewToggle } from '@/components/feed/feed-view-toggle'
import { FilterBar } from '@/components/shared/filter-bar'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { cn } from '@/lib/utils'
import { isInlineNewsReading } from '@/lib/preferences/news-reading-view'
import { readerPageSize } from '@/lib/reader-page-size'

export async function renderTopicLatestPage({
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
  const inline = isInlineNewsReading(searchParams)
  const queryParams = {
    topic: id,
    ...(searchParams.unread === '1' ? { read: false } : {}),
    limit: readerPageSize(inline),
  }
  const request = getRssFeedItems({
    searchParams: queryParams,
  })

  const viewerRequest = stream ? getCurrentUser() : null
  if (viewerRequest) observeSectionRequest(request, 'topic-latest', viewerRequest)
  const renderList = (data: Awaited<typeof request>) => (
    <NewsItemList
      impressions={{ list_kind: 'topic_news', list_id: topicId }}
      data={projectMediaListing(data, inline)}
      inline={inline}
      nextPageEndpoint='/api/v1/rss-feed-items'
      nextPageParams={queryParams}
    >
      <RssFeedItemModal
        pathname={pathname}
        searchParams={searchParams}
      />
    </NewsItemList>
  )
  const [viewer, t] = stream ? await Promise.all([viewerRequest, getTranslations()]) : [null, null]
  const list =
    viewer && t
      ? await renderStreamedSection(true, request, t, renderList)
      : renderList(await request)
  return (
    <>
      <RecentlyViewedAside />
      <FilterBar viewToggle={<FeedViewToggle inline={inline} />}>
        <div className={cn('flex items-center', FILTER_CONTROL_HEIGHT)}>
          <UnreadFilter />
        </div>
      </FilterBar>
      {list}
    </>
  )
}
