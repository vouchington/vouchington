import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { TitleRouteDropdown } from '@/components/shared/title-route-dropdown'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { FeedCategory } from '@/lib/feed-route-configs'
import { feedRouteConfigData } from '@/lib/feed-route-config-data'

export async function FeedPageHeader({
  category,
  activeFilterPath,
}: {
  category: FeedCategory
  activeFilterPath: string
}) {
  const t = await getTranslations()
  const title = t(feedRouteConfigData[category].title)
  // Feed pages are auth-only. One tab is the section's landing page; it keeps the section crumb so
  // the trail stays the same when the reader switches tabs.
  const breadcrumbItems = buildBreadcrumbsForPath(activeFilterPath, {
    isAuthenticated: true,
    tail: [{ name: title, path: activeFilterPath }],
    keepIntentCrumb: true,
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
              label: t(feedRouteConfigData.posts.title),
              href: feedRouteConfigData.posts.path,
              active: category === 'posts',
            },
            {
              label: t(feedRouteConfigData.news.title),
              href: feedRouteConfigData.news.path,
              active: category === 'news',
            },
            {
              label: t(feedRouteConfigData.podcasts.title),
              href: feedRouteConfigData.podcasts.path,
              active: category === 'podcasts',
            },
            {
              label: t(feedRouteConfigData.videos.title),
              href: feedRouteConfigData.videos.path,
              active: category === 'videos',
            },
            {
              label: t(feedRouteConfigData['referral-links'].title),
              href: feedRouteConfigData['referral-links'].path,
              active: category === 'referral-links',
            },
          ]}
        />
      </h1>
    </div>
  )
}
