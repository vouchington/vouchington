import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getPendingTopicClaims } from '@/lib/api/server/topic-claims'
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

export default async function AdminTopicClaimsPage() {
  const user = await requireTopicClaimReviewer()
  const [t, data] = await Promise.all([getTranslations(), getPendingTopicClaims()])

  const breadcrumbItems = buildBreadcrumbsForPath('/admin/topic-claims', {
    isAuthenticated: true,
    userRoles: user.roles,
    tail: [{ name: 'Topic Claims', path: '/admin/topic-claims' }],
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
        {data.claims.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.topicClaims.page.noPendingClaims_4471eb3b')}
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
      </div>
    </>
  )
}
