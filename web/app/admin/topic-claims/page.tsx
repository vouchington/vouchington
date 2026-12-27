import Link from 'next/link'
import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getStaffTopicClaims } from '@/lib/api/server/topic-claims'
import { TopicClaimReview } from '@/components/admin/topic-claim-review'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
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
        <div className='flex flex-wrap gap-4'>
          <Link
            href='/admin/topic-claims'
            aria-current={!verified ? 'page' : undefined}
            className='aria-current:underline'
          >
            {t('extracted.appeals.memberAppealRow.pendingReview_f1c45f3f')}
          </Link>
          <Link
            href='/admin/topic-claims?verified_only=true'
            aria-current={verified ? 'page' : undefined}
            className='aria-current:underline'
          >
            {t('extracted.auth.mfaStep.verified_4f783840')}
          </Link>
        </div>
        {data.claims.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {verified
              ? t('extracted.components.commandSearch.noResultsFound_7ecdbfee')
              : t('extracted.topicClaims.page.noPendingClaims_4471eb3b')}
          </p>
        ) : (
          <div className='space-y-3'>
            {data.claims.map(claim => (
              <TopicClaimReview
                key={claim.id}
                claim={claim}
              />
            ))}
          </div>
        )}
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
