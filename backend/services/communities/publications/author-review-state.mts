import type { PrivateUser } from '@services/users/types'
import type { Post } from '@voucha/types/entities/post'
import type { getCommunityPostReview } from './get.mts'

/** Why only its author and the community's moderators see a post. Never names the rule. */
export type CommunityReviewState = 'pending_approval' | 'automod_held'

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

/** The state of the viewer's own unpublished community post, or null for anything else. */
export function getAuthorCommunityReviewState(
  viewer: PrivateUser | null | undefined,
  post: ReviewStatePost,
  review: PostReview | null,
): CommunityReviewState | null {
  if (!isOwnReviewablePost(viewer, post)) return null
  if (!review || review.approved_at || review.rejected_at || review.unpublished_at) return null
  return review.automod_action === 'hold' ? 'automod_held' : 'pending_approval'
}
