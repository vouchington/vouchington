import { ReportsClient } from '@/components/admin/reports-client'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { getMemberPendingModerationReports } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.reports.page.myReports_cc6e3f45',
)

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const MEMBER_REPORT_STATUS_FILTERS = new Set([
  'all',
  'pending',
  'reviewed',
  'actioned',
  'dismissed',
])

/** The reports this member submitted, for every role: staff use `/reports` for the queue. */
export default async function MyReportsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const after = typeof params.after === 'string' ? params.after : undefined
  const before = typeof params.before === 'string' ? params.before : undefined
  const rawStatus = typeof params.status === 'string' ? params.status : undefined
  const statusFilter = rawStatus && MEMBER_REPORT_STATUS_FILTERS.has(rawStatus) ? rawStatus : 'all'
  const sort = params.sort === 'created_at_asc' ? 'created_at_asc' : 'created_at_desc'

  const [t, data, currentUser] = await Promise.all([
    getTranslations(),
    getMemberPendingModerationReports({
      searchParams: {
        limit: 50,
        mine: true,
        status: statusFilter,
        ...(after ? { after } : {}),
        ...(before ? { before } : {}),
        sort,
      },
    }),
    getCurrentUser(),
  ])

  return (
    <>
      <Breadcrumbs
        items={buildBreadcrumbsForPath('/my/reports', {
          isAuthenticated: !!currentUser,
          tail: [{ name: t('extracted.intents.admin.myReports_cc6e3f45'), path: '/my/reports' }],
        })}
      />
      <div className='mt-4 space-y-4'>
        <SettingsPageHeader
          title={t('extracted.reports.page.myReports_cc6e3f45')}
          description={t('extracted.reports.page.reportsYouSubmittedAndTheirStatus_f4653f40')}
        />
        <ReportsClient
          viewerTier='member'
          data={data}
          statusFilter={statusFilter}
          sortOrder={sort}
          currentAfter={after}
        />
      </div>
    </>
  )
}
