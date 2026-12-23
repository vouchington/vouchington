import { canViewAnonymousAuthor } from '@services/users/can-view-anonymous-author'
import type { PrivateUser } from '@services/users/types'
import type { ReviewDisputeResponse } from './types.mts'

/**
 * Applies the anonymous author rule to the review context and drops the flag the query read for
 * it. The author is hidden when no viewer is given.
 */
export function maskAnonymousReviewAuthor<T extends ReviewDisputeResponse>(
  dispute: T,
  viewer?: PrivateUser | null,
): T {
  const context = dispute.staff_context
  if (!context) return dispute
  const { is_anonymous, ...post } = context.review.post as typeof context.review.post & {
    is_anonymous?: boolean
  }
  const hidden = is_anonymous && !canViewAnonymousAuthor(post, viewer)
  return {
    ...dispute,
    staff_context: {
      ...context,
      review: { ...context.review, post: hidden ? { ...post, created_by_id: null } : post },
    },
  }
}
