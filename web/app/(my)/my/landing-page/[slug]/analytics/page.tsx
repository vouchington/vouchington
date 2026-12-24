export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyLandingPageAnalytics } from '@/lib/api/server/landing-page-analytics'
import { getMembership, getMyLandingPage, getMyLandingPages } from '@/lib/api/server'
import { hasPlusTier } from '@/lib/memberships/has-plus-tier'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import { LandingPageAnalyticsDashboard } from '@/components/my/landing-page-analytics-dashboard'
import { LandingPageAnalyticsMembershipRequired } from '@/components/my/landing-page-analytics-membership-required'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.admin.landingPageAnalyticsCard.landingPageAnalytics_3114eb92',
)

interface PageProps {
  params: Promise<{ slug: string }>
}

export default async function LandingPageAnalyticsPage({ params }: PageProps) {
  const { slug } = await params
  const currentUser = await getCurrentUser()
  if (!currentUser) notFound()

  const [pagesData, { membership }] = await Promise.all([getMyLandingPages(), getMembership()])
  const pageRow = pagesData.results.find(p => p.slug === slug)
  if (!pageRow) notFound()
  // The API refuses analytics without a paid membership, which would render as a private page.
  if (!hasPlusTier(membership)) return <LandingPageAnalyticsMembershipRequired />

  const [analytics, landingPage] = await Promise.all([
    getMyLandingPageAnalytics(pageRow.id),
    returnNullForMissingEntity(getMyLandingPage(pageRow.id)),
  ])
  if (!analytics) notFound()

  return (
    <LandingPageAnalyticsDashboard
      analytics={analytics}
      items={landingPage?.landing_page?.items ?? []}
    />
  )
}
