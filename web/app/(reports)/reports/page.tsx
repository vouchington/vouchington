import { getStaffPendingModerationReports } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import type { Metadata } from 'next'
import * as Sentry from '@sentry/nextjs'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { ReportsClient } from '@/components/admin/reports-client'
import type { ModerationReportSortParam } from '@/lib/api/client/reports'
import { getTranslations } from '@/lib/i18n/get-translations'
import { redirect } from 'next/navigation'

export const metadata: Metadata = createNoIndexMetadata('Reports')

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** A failed clustered read falls back to the flat first page. */
async function loadStaffReports({
  after,
  before,
  statusParam,
  sort,
  requestSort,
  useClusteredReports,
  aboutCommunityModerator,
}: {
  after: string | undefined
  before: string | undefined
  statusParam: string | undefined
  sort: ModerationReportSortParam
  requestSort: ModerationReportSortParam
  useClusteredReports: boolean
  aboutCommunityModerator: boolean
}) {
  try {
    const data = await getStaffPendingModerationReports({
      searchParams: {
        limit: 50,
        ...(after ? { after } : {}),
        ...(before ? { before } : {}),
        ...(statusParam ? { status: statusParam } : {}),
        sort: requestSort,
        ...(useClusteredReports ? { cluster: 'entity' as const } : {}),
        ...(aboutCommunityModerator ? { about_community_moderator: true } : {}),
      },
    })
    const effectiveClusterMode: 'entity' | 'none' = useClusteredReports ? 'entity' : 'none'
    return { data, effectiveAfter: after, effectiveClusterMode }
  } catch (err) {
    if (!useClusteredReports || aboutCommunityModerator) throw err
    Sentry.captureException(err)
    const data = await getStaffPendingModerationReports({
      searchParams: {
        limit: 50,
        ...(statusParam ? { status: statusParam } : {}),
        sort,
      },
    })
    const effectiveClusterMode: 'entity' | 'none' = 'none'
    return { data, effectiveAfter: undefined, effectiveClusterMode }
  }
}

export default async function ReportsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const after = typeof params.after === 'string' ? params.after : undefined
  const before = typeof params.before === 'string' ? params.before : undefined
  const statusParam = typeof params.status === 'string' ? params.status : undefined
  const sortParam = typeof params.sort === 'string' ? params.sort : undefined
  const clusterParam = typeof params.cluster === 'string' ? params.cluster : undefined
  const aboutCommunityModeratorParam = params.about_community_moderator === 'true'

  const currentUser = await getCurrentUser()
  const isStaff =
    (currentUser?.roles.includes('administrator') ?? false) ||
    (currentUser?.roles.includes('moderator') ?? false)
  // Members see their own reports at `/my/reports`; `/reports` is the staff queue.
  if (!isStaff) redirect(buildMemberReportsPath(params))
  const canBulkRemoveReports = currentUser?.roles.includes('administrator') ?? false
  const sort = getModerationReportSort(sortParam)
  const requestedFlatStaffSort = sortParam === 'severity' || sortParam === 'most_reported'
  const useClusteredReports = clusterParam !== 'none' && !requestedFlatStaffSort
  const clusteredSort =
    sortParam === 'created_at_asc' || sortParam === 'created_at_desc'
      ? sortParam
      : 'created_at_desc'
  const requestSort = useClusteredReports ? clusteredSort : sort
  const aboutCommunityModerator = useClusteredReports && aboutCommunityModeratorParam

  const [t, { data, effectiveAfter, effectiveClusterMode }] = await Promise.all([
    getTranslations(),
    loadStaffReports({
      after,
      before,
      statusParam,
      sort,
      requestSort,
      useClusteredReports,
      aboutCommunityModerator,
    }),
  ])
  const reportsClient = (
    <ReportsClient
      viewerTier='staff'
      data={data}
      canBulkRemove={canBulkRemoveReports}
      statusFilter={statusParam}
      sortOrder={effectiveClusterMode === 'entity' ? requestSort : sort}
      currentAfter={effectiveAfter}
      clusterMode={effectiveClusterMode}
      aboutCommunityModerator={aboutCommunityModerator}
    />
  )

  const breadcrumbItems = buildBreadcrumbsForPath('/reports', {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ name: 'Reports', path: '/reports' }],
  })

  return (
    <>
      <Breadcrumbs items={breadcrumbItems} />
      <div className='mt-4 space-y-4'>
        <div data-pw='reports-heading'>
          <AdminPageHeader
            title={t('extracted.reports.page.moderationReports_7824479e')}
            description={t('extracted.reports.page.reviewUserSubmittedReportsAndJump_9a1c4e83')}
          />
        </div>
        {reportsClient}
      </div>
    </>
  )
}

function buildMemberReportsPath(params: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      query.append(key, item)
    }
  }
  const queryString = query.toString()
  return queryString ? `/my/reports?${queryString}` : '/my/reports'
}

function getModerationReportSort(rawSort: string | undefined): ModerationReportSortParam {
  if (
    rawSort === 'severity' ||
    rawSort === 'most_reported' ||
    rawSort === 'created_at_asc' ||
    rawSort === 'created_at_desc'
  ) {
    return rawSort
  }
  return 'severity'
}
