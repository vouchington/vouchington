import { getUserLabel } from '@/lib/users/user-helpers'
import type { Post } from '@/types/posts'
import type { Translator } from '@ts-shared/ui-messages'

/** Names the author of a comment on its own page, and stands in for a removed or waiting comment. */
export function getPermalinkAuthorLabel(post: Post, t: Translator): string {
  if (post.placeholder_state === 'unmoderated') {
    return t('extracted.comments.commentPermalink.pendingReview_f1c45f3f')
  }
  if (post.deleted_at || post.placeholder_state === 'deleted') {
    return t('extracted.comments.commentPermalink.deleted_dd5f43ed')
  }
  if (post.is_anonymous && !post.created_by) {
    return t('extracted.comments.commentPermalink.anonymous_e7a8aa2d')
  }
  return getUserLabel(post.created_by, t)
}
