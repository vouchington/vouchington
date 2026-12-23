import type { QueryOptions } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import type { ModerationReportSort } from './sort-sql.mts'
import { listRedactedModerationReports } from './redaction.mts'
import assert from 'http-assert'
import { listModerationReports } from './get.mts'
import { listClusteredModerationReports } from './clustered.mts'
import { buildReportPageInfo } from './pagination.mts'
import { withoutClusterCursorMetadata, withoutCursorMetadata } from './public-shape.mts'
import { parseReportCursor, reportCursorScope } from './cursor.mts'
import type { ModerationReportStatus, ModerationReportStatusFilter } from './config.mts'

export type ReportPageOptions = {
  limit?: number
  after?: string
  before?: string
  status?: ModerationReportStatusFilter
  sort?: ModerationReportSort
  cluster?: 'entity'
  /** Staff clustered queue only: reports about a community moderator's own content. */
  aboutCommunityModerator?: boolean
}

type StaffReport = Awaited<ReturnType<typeof listModerationReports>>['reports'][number]
type MemberReport = Awaited<ReturnType<typeof listRedactedModerationReports>>['reports'][number]
type FlatPage<T extends object> = {
  results: Omit<T, Extract<keyof T, `cursor_${string}`>>[]
  page_info: ReturnType<typeof buildReportPageInfo>
}
type RawClusterPage = Awaited<ReturnType<typeof listClusteredModerationReports>>
type PublicCluster = ReturnType<typeof withoutClusterCursorMetadata>
type ClusterPage = Omit<RawClusterPage, 'results' | 'duplicate_clusters'> & {
  results: PublicCluster[]
  duplicate_clusters: Array<
    Omit<RawClusterPage['duplicate_clusters'][number], 'clusters'> & { clusters: PublicCluster[] }
  >
}
export function listModerationReportPage(
  audience: 'staff',
  viewer: PrivateUser,
  args: ReportPageOptions & { cluster: 'entity'; status?: ModerationReportStatus },
): Promise<ClusterPage>
export function listModerationReportPage(
  audience: 'staff',
  viewer: PrivateUser,
  args: ReportPageOptions & { cluster?: undefined },
  queryOptions?: QueryOptions,
): Promise<FlatPage<StaffReport>>
export function listModerationReportPage(
  audience: 'member',
  ownerId: string,
  args: ReportPageOptions & { cluster?: undefined },
  queryOptions?: QueryOptions,
): Promise<FlatPage<MemberReport>>
export function listModerationReportPage(
  audience: 'staff' | 'member',
  subject: PrivateUser | string,
  args: ReportPageOptions,
): Promise<ClusterPage | FlatPage<StaffReport> | FlatPage<MemberReport>>
export async function listModerationReportPage(
  audience: 'staff' | 'member',
  subject: PrivateUser | string,
  args: ReportPageOptions,
  queryOptions?: QueryOptions,
) {
  // Staff pass the viewer; members pass their own id, which scopes the list to their reports.
  const viewer = typeof subject === 'string' ? undefined : subject
  const ownerId = typeof subject === 'string' ? subject : null
  assert(!(args.after && args.before), 422, 'after and before cannot be combined')
  const status = args.status ?? 'pending'
  const sort = args.cluster
    ? args.sort === 'created_at_asc'
      ? args.sort
      : 'created_at_desc'
    : (args.sort ?? (audience === 'staff' ? 'severity' : 'created_at_desc'))
  const cursor = args.after || args.before ? parseReportCursor((args.after ?? args.before)!) : null
  const cursorScope = reportCursorScope(audience, ownerId)
  assert(
    !cursor || (cursor.scope === cursorScope && cursor.sort === sort && cursor.status === status),
    422,
    'Invalid cursor',
  )
  const options = {
    limit: args.limit ?? 25,
    status,
    sort,
    beforeCursor: cursor,
    cursorDirection: args.before ? ('before' as const) : ('after' as const),
  }
  if (args.cluster) {
    assert(audience === 'staff', 403, 'Forbidden')
    assert(status !== 'all', 422, 'status=all cannot be combined with cluster=entity')
    assert(!cursor || cursor.cluster, 422, 'Invalid cursor')
    const response = await listClusteredModerationReports({
      ...options,
      status,
      beforeCursor: cursor?.cluster ? cursor : null,
      cursorScope,
      aboutCommunityModerator: args.aboutCommunityModerator,
      viewer,
    })
    return {
      ...response,
      results: response.results.map(withoutClusterCursorMetadata),
      duplicate_clusters: response.duplicate_clusters.map(duplicate => ({
        ...duplicate,
        clusters: duplicate.clusters.map(withoutClusterCursorMetadata),
      })),
    }
  }
  assert(!cursor || !cursor.cluster, 422, 'Invalid cursor')
  if (audience === 'member') assert(ownerId, 403, 'Forbidden')
  const { reports, hasNextPage, hasPreviousPage } = await (audience === 'staff'
    ? listModerationReports({ ...options, viewer }, queryOptions)
    : listRedactedModerationReports({ ...options, reporterUserId: ownerId! }, queryOptions))
  return {
    results: reports.map(withoutCursorMetadata),
    page_info: buildReportPageInfo(reports, hasNextPage, hasPreviousPage, {
      sort,
      status,
      scope: cursorScope,
    }),
  }
}
