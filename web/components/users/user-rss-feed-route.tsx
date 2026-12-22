import { notFound } from 'next/navigation'
import { getUserRssFeedsCollection } from '@/lib/api/server'
import { PaginatedUserRssFeedList } from './paginated-user-rss-feed-list'
import { getTranslations } from '@/lib/i18n/get-translations'

export async function UserViewedRssFeedRoute({
  idOrUsername,
  feedType,
  emptyTitle,
  emptyDescription,
}: {
  idOrUsername: string
  feedType?: 'article' | 'podcast' | 'video'
  emptyTitle?: string
  emptyDescription?: string
}) {
  const [t, feedsData] = await Promise.all([
    getTranslations(),
    getUserRssFeedsCollection(idOrUsername, 'viewed', { feedType }),
  ])
  if (!feedsData) notFound()

  return (
    <PaginatedUserRssFeedList
      initialData={feedsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/rss-feeds/viewed`}
      params={feedType ? { feed_type: feedType } : undefined}
      emptyTitle={
        emptyTitle ?? t('extracted.users.userRssFeedRoute.noRecentlyViewedFeeds_a76ac15f')
      }
      emptyDescription={
        emptyDescription ??
        t('extracted.users.userRssFeedRoute.thereAreNoRecentlyViewedFeeds_722a13c8')
      }
    />
  )
}
