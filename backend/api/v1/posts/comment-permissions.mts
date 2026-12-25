import type { CommunityMemberRole } from '@services/communities/types'
import {
  currentUserCanDeletePost,
  currentUserCanLockPost,
  currentUserCanUpdatePost,
  isPostContentEditable,
} from '@services/posts/authorization'
import type { PrivateUser } from '@services/users'
import type { Post } from '@voucha/types/entities/post'

/** Adds the actions the viewer may take. A comment without them shows no Edit, Delete or Lock. */
export function withCommentPermissions<T extends Post>(
  currentUser: PrivateUser,
  comment: T,
  communityMemberRole: CommunityMemberRole | null,
  now: number,
) {
  // A placeholder carries no text or author, so it offers no action.
  if (comment.placeholder_state) return comment
  return {
    ...comment,
    ...(currentUserCanUpdatePost(currentUser, comment)
      ? { can_edit_content: isPostContentEditable(currentUser, comment, now) }
      : {}),
    can_delete: currentUserCanDeletePost(currentUser, comment, { communityMemberRole }),
    can_lock: currentUserCanLockPost(currentUser, comment, { communityMemberRole }),
  }
}
