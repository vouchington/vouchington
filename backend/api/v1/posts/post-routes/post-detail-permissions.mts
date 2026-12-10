import { getCommunityPostReview } from '@services/communities/publications/get'
import type { CommunityMemberRole } from '@services/communities/types'
import {
  currentUserCanDeletePost,
  currentUserCanLockPost,
  currentUserCanUnpublishFromCommunity,
  currentUserCanUpdatePost,
  isPostContentEditable,
  type Post,
} from '@services/posts'
import type { PrivateUser } from '@services/users/types'

export async function getPostDetailPermissions(
  currentUser: PrivateUser | null,
  post: Post,
  communityMemberRole: CommunityMemberRole | null,
) {
  const fields: Record<string, boolean> = {}
  if (currentUser && currentUserCanUpdatePost(currentUser, post)) {
    fields.can_edit_content = isPostContentEditable(currentUser, post, Date.now())
  }
  if (currentUserCanDeletePost(currentUser, post, { communityMemberRole })) fields.can_delete = true
  if (currentUserCanUnpublishFromCommunity(currentUser, post, { communityMemberRole })) {
    const review = await getCommunityPostReview(post.community_id!, post.id)
    if (review?.approved_at && !review.rejected_at && !review.unpublished_at) {
      fields.can_unpublish_from_community = true
    }
  }
  if (currentUserCanLockPost(currentUser, post, { communityMemberRole })) fields.can_lock = true
  return fields
}
