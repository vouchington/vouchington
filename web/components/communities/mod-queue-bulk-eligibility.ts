import type { CommunityModerationReport } from '@/types/api-responses'
import type { ModQueueSelectionKey } from './mod-queue-state'

export function isBulkActionableReport(report: CommunityModerationReport) {
  return report.status === 'pending' && !report.community_ban_evasion
}

// The server keeps a community moderator's reason only when it rejects a post waiting for approval.
export function bulkSelectionIncludesPublishedContent(
  reports: readonly CommunityModerationReport[],
  selectedKeys: ReadonlySet<ModQueueSelectionKey>,
) {
  return reports.some(
    report =>
      (report.entity_type === 'comment' ||
        (report.entity_type === 'post' && report.target_pending_community_review !== true)) &&
      isBulkActionableReport(report) &&
      selectedKeys.has(`report:${report.id}`),
  )
}

// Bulk removal deletes reported comments, and deleting a comment takes no note.
export function bulkSelectionIncludesComment(
  reports: readonly CommunityModerationReport[],
  selectedKeys: ReadonlySet<ModQueueSelectionKey>,
) {
  return reports.some(
    report =>
      report.entity_type === 'comment' &&
      isBulkActionableReport(report) &&
      selectedKeys.has(`report:${report.id}`),
  )
}
