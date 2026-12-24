import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getModerationAppeals } from '@/lib/api/server/appeals'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { AppealsClient } from '@/components/appeals/appeals-client'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.appeals.page.moderationAppeals_3982fa5d',
)

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ModerationAppealsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const cursor = typeof params.cursor === 'string' ? params.cursor : undefined
  const statusParam = typeof params.status === 'string' ? params.status : undefined

  const request = getModerationAppeals({
    searchParams: {
      limit: 50,
      ...(cursor ? { cursor } : {}),
      ...(statusParam ? { status: statusParam } : {}),
    },
  })
  const viewer = getCurrentUser()
  observeSectionRequest(request, 'reports/appeals', viewer)
  const [t, currentUser] = await Promise.all([getTranslations(), viewer])
  const isStaff =
    (currentUser?.roles.includes('administrator') ?? false) ||
    (currentUser?.roles.includes('moderator') ?? false)

  const breadcrumbItems = buildBreadcrumbsForPath('/appeals', {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ name: t('extracted.appeals.page.moderationAppeals_3982fa5d'), path: '/appeals' }],
  })

  return (
    <>
      <Breadcrumbs items={breadcrumbItems} />
      <div
        className='mt-4 space-y-4'
        data-pw='appeals-heading'
      >
        <AdminPageHeader
          title={t('extracted.appeals.page.moderationAppeals_3982fa5d')}
          description={
            isStaff
              ? t('extracted.appeals.page.reviewAppealsFiledByMembers_6a2d9f14')
              : t('extracted.appeals.page.appealsAgainstModerationDecisions_8f3b1c72')
          }
        />
        {await renderStreamedSection(
          !!currentUser,
          request,
          t,
          data => (
            <AppealsClient
              viewerTier={isStaff ? 'staff' : 'member'}
              viewerRole={
                currentUser?.roles.includes('administrator')
                  ? 'administrator'
                  : currentUser?.roles.includes('moderator')
                    ? 'moderator'
                    : 'member'
              }
              data={data}
              statusFilter={statusParam}
            />
          ),
          null,
        )}
      </div>
    </>
  )
}
