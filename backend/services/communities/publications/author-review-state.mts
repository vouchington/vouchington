import type { PrivateUser } from '@services/users/types'
import type { Post } from '@voucha/types/entities/post'
import { getCommunityPostReview } from './get.mts'

export const COMMUNITY_REVIEW_STATES = ['pending_approval', 'automod_held'] as const

/** Why only its author and the community's moderators see a post. Never names the rule. */
export type CommunityReviewState = (typeof COMMUNITY_REVIEW_STATES)[number]

/** The state of the viewer's own unpublished community post, or null for anything else. */
export async function getAuthorCommunityReviewState(
  viewer: PrivateUser | null | undefined,
  post: Pick<Post, 'id' | 'community_id' | 'created_by_id' | 'post_type' | 'clearance_status'>,
): Promise<CommunityReviewState | null> {
  if (!viewer || post.created_by_id !== viewer.id) return null
  if (!post.community_id || post.post_type === 'comment') return null
  if (post.clearance_status === 'rejected') return null
  const review = await getCommunityPostReview(post.community_id, post.id)
  if (!review || review.approved_at || review.rejected_at || review.unpublished_at) return null
  return review.automod_action === 'hold' ? 'automod_held' : 'pending_approval'
}
