import type { DeletePostResponseBody } from '@/types/api-responses'
import type { AdminModerationReport, AdminModerationReportCluster } from './reports-client-types'
import { isOrdinaryPendingReport } from './report-action-eligibility'

export function deletionClosesCluster(
  cluster: AdminModerationReportCluster,
  outcome: DeletePostResponseBody['outcome'],
) {
  // A sampled cluster may omit pending proof requests. Let the refresh settle it.
  return (
    outcome === 'deleted' ||
    (!cluster.summary_capped &&
      !cluster.report_count_capped &&
      cluster.reports.length === cluster.report_count &&
      !cluster.reports.some(report => report.reason === 'proof'))
  )
}

export function deletedClusters(
  clusters: AdminModerationReportCluster[],
  postIds: string[],
  results: PromiseSettledResult<DeletePostResponseBody>[],
) {
  const outcomes = new Map(postIds.map((id, index) => [id, results[index]]))
  return clusters.filter(cluster => {
    const result = outcomes.get(cluster.entity_id)
    return result?.status === 'fulfilled' && deletionClosesCluster(cluster, result.value.outcome)
  })
}

export function selectOrdinaryPendingReports(
  cluster: AdminModerationReportCluster,
): AdminModerationReport[] {
  return cluster.reports.filter(isOrdinaryPendingReport)
}

export function ordinaryResolutionRemovesWholeCluster(
  cluster: AdminModerationReportCluster,
  results: PromiseSettledResult<unknown>[],
): boolean {
  const ordinaryReports = selectOrdinaryPendingReports(cluster)
  return (
    ordinaryReports.length === cluster.report_count &&
    results.length === ordinaryReports.length &&
    results.every(result => result.status === 'fulfilled')
  )
}

export function formatSettledFailure(
  message: string,
  results: PromiseSettledResult<unknown>[],
): Error {
  const failures = results.filter(result => result.status === 'rejected')
  const firstReason = failures[0]?.reason
  const detail = firstReason instanceof Error ? firstReason.message : String(firstReason)
  return new Error(
    `${message}: ${failures.length} failed${detail ? `; first error: ${detail}` : ''}`,
  )
}
