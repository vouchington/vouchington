import type { ModerationReportReasonBreakdown } from '@services/moderation-reports/clustered-types'
import type { withoutClusterCursorMetadata } from '@services/moderation-reports/public-shape'

/** Released native clients can render a proof flag using their existing Other label. */
export function withNativeProofReason<T extends { reason: string }>(report: T) {
  return report.reason === 'proof' ? { ...report, reason: 'other' as const } : report
}

export function withNativeProofCluster(cluster: ReturnType<typeof withoutClusterCursorMetadata>) {
  return {
    ...cluster,
    reason_breakdown: withNativeProofBreakdown(cluster.reason_breakdown),
    reports: cluster.reports.map(withNativeProofReason),
  }
}

export function withNativeProofBreakdown(breakdown: ModerationReportReasonBreakdown) {
  const proof = breakdown.find(entry => entry.reason === 'proof')
  if (!proof) return breakdown
  const other = breakdown.find(entry => entry.reason === 'other')
  return [
    ...breakdown.filter(entry => entry.reason !== 'proof' && entry.reason !== 'other'),
    { reason: 'other' as const, count: proof.count + (other?.count ?? 0) },
  ]
}
