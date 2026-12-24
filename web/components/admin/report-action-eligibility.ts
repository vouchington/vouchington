import type { AdminModerationReport } from './reports-client-types'

export function isOrdinaryPendingReport(report: AdminModerationReport): boolean {
  return report.status === 'pending' && !report.is_system_generated && !report.community_ban_evasion
}

/**
 * A warning from a report goes to a user or a post's author. The server finds that person: their
 * id is withheld for an anonymous post.
 */
export function isWarnableReportTarget({ entity_type }: AdminModerationReport): boolean {
  return entity_type === 'user' || entity_type === 'post' || entity_type === 'comment'
}

export function isReportRerunPending(
  reportId: string,
  reports: AdminModerationReport[],
  pendingEntities: ReadonlySet<string>,
): boolean {
  const report = reports.find(candidate => candidate.id === reportId)
  return Boolean(report && pendingEntities.has(`${report.entity_type}:${report.entity_id}`))
}
