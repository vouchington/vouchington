import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PaginatedUserRssFeedList } from '@/components/users/paginated-user-rss-feed-list'
import { getUserRssFeedsCollection } from '@/lib/api/server'
import { getTranslations } from '@/lib/i18n/get-translations'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
  searchParams: Promise<{ feed_type?: string }>
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ idOrUsername: string }>
}): Promise<Metadata> {
  const { idOrUsername } = await params
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.followedSources')
}

export default async function UserFollowingRssFeedsRoute({ params, searchParams }: PageProps) {
  const [{ idOrUsername }, { feed_type: feedType }] = await Promise.all([params, searchParams])
  const [t, rssFeedsData] = await Promise.all([
    getTranslations(),
    getUserRssFeedsCollection(idOrUsername, 'following', { feedType }),
  ])
  if (!rssFeedsData) notFound()

  return (
    <PaginatedUserRssFeedList
      initialData={rssFeedsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/rss-feeds/following`}
      params={{ feed_type: feedType }}
      emptyTitle={t('extracted.following.page.noFollowedSources_cf128ec1')}
      emptyDescription={t('extracted.following.page.thisUserIsNotFollowing_6d9a2f47')}
    />
  )
}
