import type { MessageKey } from '@ts-shared/ui-messages'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { TitleRouteDropdown } from '@/components/shared/title-route-dropdown'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { FeedCategory } from '@/lib/feed-route-configs'
import { feedRouteConfigData } from '@/lib/feed-route-config-data'

const feedTitleLabels: Record<FeedCategory, MessageKey> = {
  posts: 'extracted.feed.feedPageHeader.myPostsFeed_a1ed6e47',
  news: 'extracted.feed.feedPageHeader.myNewsFeed_45cd71ae',
  podcasts: 'extracted.feed.feedPageHeader.myPodcastEpisodesFeed_a0c523e2',
  videos: 'extracted.feed.feedPageHeader.myVideoFeed_d4cade0f',
  'referral-links': 'extracted.feed.feedPageHeader.myReferralLinkFeed_d8f7c5a4',
}

export async function FeedPageHeader({
  category,
  activeFilterPath,
}: {
  category: FeedCategory
  activeFilterPath: string
}) {
  const t = await getTranslations()
  const title = t(feedTitleLabels[category])
  // Feed pages are auth-only; breadcrumbs collapse to [] on the landing page
  // (intent landing path === activeFilterPath) and show [Intent, Title] on sub-filters
  const breadcrumbItems = buildBreadcrumbsForPath(activeFilterPath, {
    isAuthenticated: true,
    tail: [{ name: title, path: activeFilterPath }],
  })
  return (
    <div className='min-w-0 max-w-full space-y-3'>
      <Breadcrumbs items={breadcrumbItems} />
      <h1
        data-pw='feed-page-heading'
        className='min-w-0 max-w-full leading-none'
      >
        <TitleRouteDropdown
          label={title}
          items={[
            {
              label: t(feedTitleLabels.posts),
              href: feedRouteConfigData.posts.path,
              active: category === 'posts',
            },
            {
              label: t(feedTitleLabels.news),
              href: feedRouteConfigData.news.path,
              active: category === 'news',
            },
            {
              label: t(feedTitleLabels.podcasts),
              href: feedRouteConfigData.podcasts.path,
              active: category === 'podcasts',
            },
            {
              label: t(feedTitleLabels.videos),
              href: feedRouteConfigData.videos.path,
              active: category === 'videos',
            },
            {
              label: t(feedTitleLabels['referral-links']),
              href: feedRouteConfigData['referral-links'].path,
              active: category === 'referral-links',
            },
          ]}
        />
      </h1>
    </div>
  )
}
