export const dynamic = 'force-dynamic'

import { getCommunityApplications } from '@/lib/api/server'
import { ApplicationReview } from '@/components/communities/application-review'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import type { Metadata } from 'next'
import { findTitleCommunity, runsCommunity } from '../find-title-community'
import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCommunityStaff } from '../require-community-staff'

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const [community, t] = await Promise.all([
    findTitleCommunity(slug, runsCommunity),
    getTranslations(),
  ])
  if (!community) return {}
  return createNoIndexMetadata(
    t('shared.pageTitle.communityApplications', { community: community.name }),
  )
}

export default async function CommunityApplicationsPage({ params }: PageProps) {
  const { slug } = await params
  const community = await requireCommunityStaff(slug)
  const [t, applicationsData] = await Promise.all([
    getTranslations(),
    getCommunityApplications(slug),
  ])

  return (
    <div className='space-y-6'>
      <div>
        <h2
          className='text-2xl font-bold'
          data-pw='community-applications-heading'
        >
          {t('extracted.applications.page.applications_98e33b0f')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {t('extracted.applications.page.reviewMembershipApplications_e76871f5')}
        </p>
      </div>
      <ApplicationReview
        data={applicationsData}
        communitySlug={community.slug}
      />
    </div>
  )
}
