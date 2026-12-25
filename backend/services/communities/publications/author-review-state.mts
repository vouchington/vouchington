import { isModerationStaff } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import type { CommunityMemberRole } from '../types.mts'
import type { Post } from '@voucha/types/entities/post'
import type { getCommunityPostReview } from './get.mts'

/** Why a post is hidden from others, told to its author or a community moderator. Never names the rule. */
export type CommunityReviewState =
  | 'pending_approval'
  | 'automod_held'
  | 'community_rejected'
  | 'community_removed'

type ReviewStatePost = Pick<
  Post,
  'id' | 'community_id' | 'created_by_id' | 'post_type' | 'clearance_status'
>
type PostReview = Awaited<ReturnType<typeof getCommunityPostReview>>

/** Whether the post is one the viewer may have to be told about: their own community post. */
export function isOwnReviewablePost(
  viewer: PrivateUser | null | undefined,
  post: ReviewStatePost,
): boolean {
  if (!viewer || post.created_by_id !== viewer.id) return false
  if (!post.community_id || post.post_type === 'comment') return false
  return post.clearance_status !== 'rejected'
}

/** The state of the viewer's own unpublished or community-rejected post, or null for anything else. */
export function getAuthorCommunityReviewState(
  viewer: PrivateUser | null | undefined,
  post: ReviewStatePost,
  review: PostReview | null,
): CommunityReviewState | null {
  if (!isOwnReviewablePost(viewer, post)) return null
  if (!review || review.approved_at || review.unpublished_at || review.platform_override_at)
    return null
  if (review.rejected_at) return 'community_rejected'
  return review.automod_action === 'hold' ? 'automod_held' : 'pending_approval'
}

/**
 * Whether the review state makes the post strictly read-only on post detail (no edit, delete,
 * comment, tag, save, subscribe, share, or proof controls).
 */
export function isReadOnlyCommunityReviewState(
  state: CommunityReviewState | null | undefined,
): boolean {
  return state === 'community_removed' || state === 'community_rejected'
}

/**
 * The plain-text rejection reason written by a community moderator, or null when absent, blank,
 * not rejected/removed, or decided by a platform override (which stores a reason code instead).
 */
export function getCommunityRejectionReason(review: PostReview | null): string | null {
  if (!review || review.platform_override_at) return null
  if (!review.rejected_at && !review.unpublished_at) return null
  const reason = review.rejection_reason?.trim()
  return reason ? reason : null
}

/**
 * The community rejection reason when the viewer is allowed to read it on post detail: the post's
 * author, an active community owner/moderator, or platform moderation staff on someone else's post,
 * and never when platform clearance rejected the post.
 */
export function getAuthorizedCommunityRejectionReason(
  viewer: PrivateUser | null | undefined,
  post: ReviewStatePost,
  state: CommunityReviewState | null,
  review: PostReview | null,
): string | null {
  if (!viewer || post.clearance_status === 'rejected') return null
  const canRead =
    isReadOnlyCommunityReviewState(state) ||
    (isModerationStaff(viewer) && post.created_by_id !== viewer.id)
  return canRead ? getCommunityRejectionReason(review) : null
}

/**
 * `community_removed` for a moderator reading a post their community rejected or removed, which is
 * read-only for them. Call it only once the post access check has admitted the viewer.
 */
export function getModeratorCommunityReviewState(
  viewer: PrivateUser | null | undefined,
  post: ReviewStatePost,
  review: PostReview | null,
  communityMemberRole: CommunityMemberRole | null,
): CommunityReviewState | null {
  if (!viewer || post.created_by_id === viewer.id || isModerationStaff(viewer)) return null
  if (communityMemberRole !== 'owner' && communityMemberRole !== 'moderator') return null
  return review?.rejected_at || review?.unpublished_at ? 'community_removed' : null
}
