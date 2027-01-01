export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyLandingPageAnalytics } from '@/lib/api/server/landing-page-analytics'
import { getMyLandingPage, getMyLandingPages } from '@/lib/api/server'
import { ApiError, returnNullForMissingEntity } from '@vouchington/api-client'
import { LandingPageAnalyticsDashboard } from '@/components/my/landing-page-analytics-dashboard'
import { LandingPageAnalyticsMembershipRequired } from '@/components/my/landing-page-analytics-membership-required'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'
import { myLandingPageHref } from '@/lib/links/entity-href'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.admin.landingPageAnalyticsCard.landingPageAnalytics_3114eb92',
)

interface PageProps {
  params: Promise<{ slug: string }>
}

/**
 * The API decides who may read analytics: it keeps some memberships entitled past their end date.
 * It refuses a page's owner only for want of a membership.
 */
async function readAnalytics(pageId: string) {
  try {
    return await getMyLandingPageAnalytics(pageId)
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) return 'membership-required'
    throw err
  }
}

export default async function LandingPageAnalyticsPage({ params }: PageProps) {
  const { slug } = await params
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) notFound()

  const pagesData = await getMyLandingPages()
  const pageRow = pagesData.results.find(p => p.slug === slug)
  if (!pageRow) notFound()

  const [analytics, landingPage] = await Promise.all([
    readAnalytics(pageRow.id),
    returnNullForMissingEntity(getMyLandingPage(pageRow.id)),
  ])
  if (!analytics) notFound()

  return (
    <div className='mx-auto max-w-3xl space-y-4'>
      <PathBreadcrumbs
        title={t('extracted.my.landingPageAnalyticsDashboard.analytics_94c116ee')}
        parents={[{ name: pageRow.title, path: myLandingPageHref(pageRow) }]}
      />
      {analytics === 'membership-required' ? (
        <LandingPageAnalyticsMembershipRequired />
      ) : (
        <LandingPageAnalyticsDashboard
          analytics={analytics}
          items={landingPage?.landing_page?.items ?? []}
        />
      )}
    </div>
  )
}
