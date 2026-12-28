import type { BulkReasonAuthorVisibility } from '@/components/moderation/bulk-removal-reason'
import type { CommunityModerationReport } from '@/types/api-responses'
import type { Post } from '@/types/posts'
import type { ModQueueSelectionKey } from './mod-queue-state'

export function isBulkActionableReport(report: CommunityModerationReport) {
  return report.status === 'pending' && !report.community_ban_evasion
}

// The server keeps a community moderator's reason only when it rejects a post waiting for approval.
function bulkSelectionIncludesPublishedContent(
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

// Rejecting an automod-held post is stored as a removal, and the author of a post that platform
// clearance rejected cannot open it, so only other waiting posts show them the moderator's reason.
function getBulkReasonAuthorVisibility(
  posts: readonly Pick<Post, 'id' | 'automod_hold' | 'clearance_status'>[],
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
      if (hidesReasonFromAuthor(post)) hasNonWaiting = true
      else hasWaiting = true
    } else if (key.startsWith('report:')) {
      const report = reportById.get(key.slice(7))
      if (!report || !isBulkActionableReport(report)) continue
      if (report.entity_type === 'post' && report.target_pending_community_review === true) {
        const post = postById.get(report.entity_id)
        if (report.target_automod_held === true || (post && hidesReasonFromAuthor(post))) {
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

function hidesReasonFromAuthor(post: Pick<Post, 'automod_hold' | 'clearance_status'>) {
  return Boolean(post.automod_hold) || post.clearance_status === 'rejected'
}

// Bulk removal deletes reported comments, and deleting a comment takes no note.
function bulkSelectionIncludesComment(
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

function countBulkRemovableSelection(
  posts: readonly Pick<Post, 'id'>[],
  reports: readonly CommunityModerationReport[],
  selectedKeys: ReadonlySet<ModQueueSelectionKey>,
  canRemoveReportedComments = true,
) {
  const postIds = new Set(posts.map(post => post.id))
  const reportById = new Map(reports.map(report => [report.id, report]))
  let count = 0
  for (const key of selectedKeys) {
    if (key.startsWith('post:')) {
      if (postIds.has(key.slice(5))) count += 1
    } else if (key.startsWith('report:')) {
      const report = reportById.get(key.slice(7))
      if (!report || !isBulkActionableReport(report)) continue
      if (report.entity_type === 'post') count += 1
      else if (report.entity_type === 'comment' && canRemoveReportedComments) count += 1
    }
  }
  return count
}

export function getModQueueBulkToolbarState(
  queue: {
    isStaff: boolean
    posts: readonly Pick<Post, 'id' | 'automod_hold' | 'clearance_status'>[]
    reports: readonly CommunityModerationReport[]
  },
  selectedKeys: ReadonlySet<ModQueueSelectionKey>,
  canRemoveReportedComments = true,
) {
  return {
    authorVisibility: queue.isStaff
      ? ('none' as const)
      : getBulkReasonAuthorVisibility(queue.posts, queue.reports, selectedKeys),
    commentsDropPrivateNote:
      queue.isStaff &&
      canRemoveReportedComments &&
      bulkSelectionIncludesComment(queue.reports, selectedKeys),
    publishedContentDropsReason:
      !queue.isStaff && bulkSelectionIncludesPublishedContent(queue.reports, selectedKeys),
    removableCount: countBulkRemovableSelection(
      queue.posts,
      queue.reports,
      selectedKeys,
      canRemoveReportedComments,
    ),
  }
}
