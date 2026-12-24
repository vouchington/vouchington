import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { DisputesListRows } from '@/components/disputes/disputes-list-skeleton'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import { redirect } from 'next/navigation'
import { isModerationStaff } from '@/lib/auth/account-type'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getReviewDisputes } from '@/lib/api/server/disputes'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { DisputesClient } from '@/components/disputes/disputes-client'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.disputes.page.reviewDisputes_25c25858',
)

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ReviewDisputesPage({ searchParams }: PageProps) {
  const currentUser = await getCurrentUser()
  if (!currentUser) redirect(await requestLoginHref())
  if (!isModerationStaff(currentUser)) redirect('/my/disputes')

  const params = await searchParams
  const cursor = typeof params.cursor === 'string' ? params.cursor : undefined
  const statusParam = typeof params.status === 'string' ? params.status : undefined

  const request = getReviewDisputes({
    searchParams: {
      limit: 50,
      ...(cursor ? { cursor } : {}),
      ...(statusParam ? { status: statusParam } : {}),
    },
  })
  observeSectionRequest(request, 'reports/disputes')
  const t = await getTranslations()

  const breadcrumbItems = buildBreadcrumbsForPath('/disputes', {
    isAuthenticated: true,
    userRoles: currentUser.roles,
    tail: [{ name: t('extracted.disputes.page.reviewDisputes_25c25858'), path: '/disputes' }],
  })

  return (
    <>
      <Breadcrumbs items={breadcrumbItems} />
      <div
        className='mt-4 space-y-4'
        data-pw='disputes-heading'
      >
        <AdminPageHeader
          title={t('extracted.disputes.page.reviewDisputes_25c25858')}
          description={t('extracted.disputes.page.reviewDisputesFiledByVerified_4c9e2a56')}
        />
        {await renderStreamedSection(
          true,
          request,
          t,
          data => (
            <DisputesClient
              viewerTier='staff'
              data={data}
              statusFilter={statusParam}
            />
          ),
          <DisputesListRows />,
        )}
      </div>
    </>
  )
}
