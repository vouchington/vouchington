import type { BulkReasonAuthorVisibility } from '@/components/moderation/bulk-removal-reason'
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

// Rejecting an automod-held post is stored as a removal, so only non-held waiting posts show the
// moderator's reason to their author.
export function getBulkReasonAuthorVisibility(
  posts: readonly { id: string; automod_hold?: unknown }[],
  reports: readonly CommunityModerationReport[],
  selectedKeys: ReadonlySet<ModQueueSelectionKey>,
): BulkReasonAuthorVisibility {
  const postById = new Map(posts.map(post => [post.id, post]))
  const reportById = new Map(reports.map(report => [report.id, report]))
  let hasWaiting = false
  let hasNonWaiting = false
  for (const key of selectedKeys) {
    if (key.startsWith('post:')) {
      const post = postById.get(key.slice(5))
      if (!post) continue
      if (post.automod_hold) hasNonWaiting = true
      else hasWaiting = true
    } else if (key.startsWith('report:')) {
      const report = reportById.get(key.slice(7))
      if (!report || !isBulkActionableReport(report)) continue
      if (report.entity_type === 'post' && report.target_pending_community_review === true) {
        if (
          report.target_automod_held === true ||
          Boolean(postById.get(report.entity_id)?.automod_hold)
        ) {
          hasNonWaiting = true
        } else {
          hasWaiting = true
        }
      } else {
        hasNonWaiting = true
      }
    }
  }
  return !hasWaiting ? 'none' : hasNonWaiting ? 'waiting-only' : 'all'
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
