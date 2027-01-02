import Link from 'next/link'
import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getStaffTopicClaims } from '@/lib/api/server/topic-claims'
import { TopicClaimList } from '@/components/admin/topic-claim-list'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'

async function requireTopicClaimReviewer() {
  const user = await getCurrentUser()
  if (!user || !isModerationStaff(user)) redirect('/')
  return user
}

export async function generateMetadata(): Promise<Metadata> {
  await requireTopicClaimReviewer()
  const t = await getTranslations()
  return createNoIndexMetadata(t('extracted.topicClaims.page.topicClaims_105cfd52'))
}

export default async function AdminTopicClaimsPage({
  searchParams,
}: {
  searchParams: Promise<{ verified_only?: string; after?: string }>
}) {
  const user = await requireTopicClaimReviewer()
  const { verified_only, after } = await searchParams
  const verified = verified_only === 'true'
  const [t, data] = await Promise.all([getTranslations(), getStaffTopicClaims(verified, after)])

  const breadcrumbItems = buildBreadcrumbsForPath('/admin/topic-claims', {
    isAuthenticated: true,
    userRoles: user.roles,
    tail: [
      { name: t('extracted.topicClaims.page.topicClaims_105cfd52'), path: '/admin/topic-claims' },
    ],
  })

  return (
    <>
      <Breadcrumbs items={breadcrumbItems} />
      <div
        className='mt-4 space-y-4'
        data-pw='admin-topic-claims'
      >
        <AdminPageHeader
          title={t('extracted.topicClaims.page.topicClaims_105cfd52')}
          description={t('extracted.topicClaims.page.reviewAndApproveOwnershipClaimsFor_181dccb1')}
        />
        <LinkTabs label={t('extracted.oauthClients.page.verificationStatus_aedfff7e')}>
          <LinkTab
            href='/admin/topic-claims'
            active={!verified}
            data-pw='admin-topic-claims-tab-pending'
          >
            {t('extracted.appeals.memberAppealRow.pendingReview_f1c45f3f')}
          </LinkTab>
          <LinkTab
            href='/admin/topic-claims?verified_only=true'
            active={verified}
            data-pw='admin-topic-claims-tab-verified'
          >
            {t('extracted.auth.mfaStep.verified_4f783840')}
          </LinkTab>
        </LinkTabs>
        <TopicClaimList
          claims={data.claims}
          emptyMessage={
            verified
              ? t('extracted.components.commandSearch.noResultsFound_7ecdbfee')
              : t('extracted.topicClaims.page.noPendingClaims_4471eb3b')
          }
        />
        {data.page_info.has_next_page && data.page_info.end_cursor && (
          <Link
            className='underline'
            href={{
              pathname: '/admin/topic-claims',
              query: { verified_only: String(verified), after: data.page_info.end_cursor },
            }}
          >
            {t('extracted.admin.reportsClient.nextPage_c08ac736')}
          </Link>
        )}
      </div>
    </>
  )
}
