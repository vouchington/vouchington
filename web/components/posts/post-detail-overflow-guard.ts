import type { Post, PostType } from '@/types/posts'
import { isEditablePostType, isReadOnlyCommunityReview } from '@/lib/post-editability'
import type { PostResponseBody } from '@/types/api-responses'

export type PostOverflowViewModel = Pick<
  Post,
  | 'id'
  | 'slug'
  | 'title'
  | 'clearance_status'
  | 'archived_at'
  | 'post_type'
  | 'privacy'
  | 'broadcast'
  | 'created_by_id'
  | 'can_edit_content'
  | 'can_delete'
  | 'removed_from_community'
  | 'can_lock'
  | 'can_unpublish_from_community'
  | 'community_id'
  | 'locked_at'
> & { community_review_state?: PostResponseBody['community_review_state'] }

function canSharePost(post: {
  post_type: PostType
  privacy?: string
  broadcast?: string
}): boolean {
  if (post.post_type === 'comment' || post.privacy !== 'public') return false
  return post.broadcast === 'everyone' || post.broadcast === 'users'
}

// Unlike sharing with followers, this puts the link in front of people without an account.
function canSharePublicly(post: PostOverflowViewModel): boolean {
  if (post.community_review_state) return false
  return canSharePost(post) && post.broadcast === 'everyone' && post.clearance_status === 'approved'
}

export interface PostOverflowContext {
  isAuthenticated: boolean
  isOwner: boolean
  isAdmin: boolean
  currentUserId: string | null
}

export interface PostOverflowVisibility {
  canAddToList: boolean
  canShare: boolean
  canSharePublicly: boolean
  canReport: boolean
  canEdit: boolean
  canDelete: boolean
  canLock: boolean
  canUnpublish: boolean
}

/**
 * Canonical source of truth for which overflow-menu items are visible for a given post + viewer.
 * Used both to gate rendering the menu trigger (hasPostOverflowActions) and to compute per-item
 * visibility inside PostDetailOverflowMenu — eliminating the risk of the two drifting apart.
 * The menu also hides the Bluesky item while the `fediverse` flag is off. That never empties it: an
 * author can delete the post, and everyone else signed in can report it, except a moderator reading
 * a removed post and an author reading a rejected one, who get no menu at all.
 */
export function getPostOverflowVisibility(
  post: PostOverflowViewModel,
  { isAuthenticated, isOwner, isAdmin, currentUserId }: PostOverflowContext,
): PostOverflowVisibility {
  // A moderator reading a removed post, or an author reading a rejected one, may only read it,
  // so sharing and reporting are refused too.
  if (!isAuthenticated || isReadOnlyCommunityReview(post.community_review_state)) {
    return {
      canAddToList: false,
      canShare: false,
      canSharePublicly: false,
      canReport: false,
      canEdit: false,
      canDelete: false,
      canLock: false,
      canUnpublish: false,
    }
  }

  return {
    canAddToList:
      currentUserId != null &&
      post.post_type !== 'comment' &&
      post.clearance_status === 'approved' &&
      !post.archived_at &&
      !post.community_review_state,
    canShare: canSharePost(post) && currentUserId != null && currentUserId !== post.created_by_id,
    canSharePublicly: canSharePublicly(post),
    canReport:
      currentUserId != null && post.created_by_id != null && currentUserId !== post.created_by_id,
    canEdit:
      isEditablePostType(post.post_type) &&
      (isAdmin || (isOwner && (post.can_edit_content ?? false))),
    canDelete: post.can_delete ?? false,
    canLock: post.can_lock ?? false,
    canUnpublish: (post.can_unpublish_from_community ?? false) && post.community_id != null,
  }
}

export function hasPostOverflowActions(
  post: PostOverflowViewModel,
  context: PostOverflowContext,
): boolean {
  const v = getPostOverflowVisibility(post, context)
  return Object.values(v).includes(true)
}
