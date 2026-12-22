import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { observeTopicRequest, renderTopicList } from './topic-stream'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { getRssFeedItems } from '@/lib/api/server'
import { NewsItemList } from '@/components/feed/news-item-list'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'

export async function renderTopicLatestPage({
  stream,
  id,
  pathname,
  searchParams,
}: {
  stream?: boolean
  id: string
  pathname: string
  searchParams: Record<string, string | string[] | undefined>
}) {
  const queryParams = { topic: id, limit: 25 }
  const request = getRssFeedItems({
    searchParams: queryParams,
  })

  const viewerRequest = stream ? getCurrentUser() : null
  if (viewerRequest) observeTopicRequest(request, 'topic-latest', viewerRequest)
  const renderList = (data: Awaited<typeof request>) => (
    <NewsItemList
      data={projectMediaListing(data)}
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
    viewer && t ? await renderTopicList(true, request, t, renderList) : renderList(await request)
  return (
    <>
      <RecentlyViewedAside />
      {list}
    </>
  )
}
