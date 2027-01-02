export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { logger } from '@ts-shared/utils/logger'
import { notFound, permanentRedirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { requireAdmin } from '@/lib/auth/require-admin'
import {
  getAdminLandingPageAnalytics,
  getAdminLandingPageCanonicalIdentity,
} from '@/lib/api/server/admin-landing-pages'
import { getUserProfile } from '@/lib/api/server/users'
import { LandingPageAnalyticsDashboard } from '@/components/my/landing-page-analytics-dashboard'
import { PageWithAside } from '@/components/page-with-aside'
import { adminLandingPageAnalyticsHref, landingPageNamedHref } from '@/lib/links/entity-href'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { isUUID } from '@ts-shared/utils/validation-core'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

interface PageProps {
  params: Promise<{ idOrUsername: string; slug: string }>
}

async function resolveAdminLandingPageAnalytics(idOrUsername: string, slug: string) {
  const ownerIsUuid = isUUID(idOrUsername)
  const pageIsUuid = isUUID(slug)
  const owner = ownerIsUuid || pageIsUuid ? await getUserProfile(idOrUsername) : null
  if ((ownerIsUuid || pageIsUuid) && !owner?.user.username) return null
  const pageIdentity = pageIsUuid ? await getAdminLandingPageCanonicalIdentity(slug) : null
  if (pageIsUuid && (!pageIdentity || pageIdentity.owner_user_id !== owner?.user.id)) return null
  const username = owner?.user.username ?? idOrUsername
  const pageSlug = pageIdentity?.page_slug ?? slug
  let analyticsData: Awaited<ReturnType<typeof getAdminLandingPageAnalytics>> = null
  try {
    analyticsData = await getAdminLandingPageAnalytics(username, pageSlug)
  } catch (err) {
    logger.error('Failed to load admin landing page analytics', { err })
  }
  if (!analyticsData) return null
  return { analyticsData, ownerIsUuid, pageIsUuid, username, pageSlug }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const currentUser = await getCurrentUser()
  if (!currentUser || !currentUser.roles.includes('administrator')) return {}
  const { idOrUsername, slug } = await params
  const resolved = await resolveAdminLandingPageAnalytics(idOrUsername, slug)
  if (!resolved) return {}
  return createNoIndexMetadata('Landing Page Analytics | Admin')
}

export default async function AdminLandingPageAnalyticsPage({ params }: PageProps) {
  await requireAdmin()
  const { idOrUsername, slug } = await params
  const resolved = await resolveAdminLandingPageAnalytics(idOrUsername, slug)
  if (!resolved) {
    notFound()
  }
  const { analyticsData, ownerIsUuid, pageIsUuid, username, pageSlug } = resolved

  if (ownerIsUuid || pageIsUuid) {
    permanentRedirect(adminLandingPageAnalyticsHref(username, pageSlug))
  }

  const t = await getTranslations()

  return (
    <PageWithAside showFooter={false}>
      <div className='space-y-6'>
        <PathBreadcrumbs
          title={t('extracted.my.landingPageAnalyticsDashboard.analytics_94c116ee')}
          parents={[{ name: username, path: landingPageNamedHref(username, pageSlug) }]}
        />
        <Link
          href={landingPageNamedHref(username, pageSlug)}
          prefetch={false}
          data-pw='admin-landing-analytics-back-link'
          className='inline-block text-sm text-muted-foreground hover:underline'
        >
          ← Landing page
        </Link>
        <LandingPageAnalyticsDashboard
          analytics={analyticsData.analytics}
          items={analyticsData.landing_page.items}
        />
      </div>
    </PageWithAside>
  )
}
