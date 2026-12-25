import { getPostsOrDeletedCommentStubs } from './deleted-comment-stubs.mts'
import { canViewPostsBatch } from './check-privacy-access-batch.mts'
import { BLOCKED_POST_TYPES } from '@voucha/types/entities/post'
import {
  commentsWithValidReplies,
  commentPlaceholderHasValidReply,
} from '@services/comments/placeholder-state'
import type { PrivateUser } from '@services/users/types'
import { canViewPost } from './check-privacy-access.mts'
import { getCommentPlaceholderState } from './comment-placeholder.mts'
import type { Post } from './types.mts'

/**
 * How a requested comment reads: as itself, as a placeholder, or not at all. A reply is readable
 * when it and its thread root pass. A deleted or unmoderated comment answers as a placeholder only
 * when a valid reply sits below it within the look-down limits, and as not found otherwise.
 *
 * `root` is the thread root, or null when `post` is the root. A caller that has to treat a
 * non-comment post the same way passes it through: it is readable or not.
 */
export async function getRequestedPostReadState(
  viewer: PrivateUser | null,
  post: Post,
  root: Post | null,
  options: {
    includeOwnUnapprovedCommunityPost?: boolean
    includeModeratedRemovedPost?: boolean
  } = {},
): Promise<'readable' | 'placeholder' | null> {
  if (post.post_type !== 'comment') {
    return post.deleted_at || !(await canViewPost(viewer, post, options)) ? null : 'readable'
  }
  if (!root || !(await canViewPost(viewer, root))) return null
  return getCommentReadStateUnderReadableRoot(viewer, post, root.id)
}

/**
 * How a comment reads once the caller has already passed `canViewPost` on its thread root, so a
 * route that checks the root itself does not repeat that read.
 */
export async function getCommentReadStateUnderReadableRoot(
  viewer: PrivateUser | null,
  comment: Post,
  rootId: string,
): Promise<'readable' | 'placeholder' | null> {
  if (!getCommentPlaceholderState(comment, viewer)) return 'readable'
  return (await commentPlaceholderHasValidReply(viewer, rootId, comment.id)) ? 'placeholder' : null
}

/** Hide can name a placeholder under a readable root. Other bookmarks need direct access. */
export async function getBookmarkPostVisibility(
  viewer: PrivateUser,
  targets: readonly { entityId: string; predicate: string }[],
) {
  const posts = await getPostsOrDeletedCommentStubs(targets.map(t => t.entityId))
  const rootIds = [
    ...new Set(posts.flatMap(post => (post?.root_post_id ? [post.root_post_id] : []))),
  ]
  const roots = await getPostsOrDeletedCommentStubs(rootIds)
  const byId = new Map(roots.map(root => [root?.id, root]))
  const candidates = posts.map((post, index) => {
    if (!post || BLOCKED_POST_TYPES.has(post.post_type)) return null
    const root = post.root_post_id ? byId.get(post.root_post_id) : post
    if (!root || root.deleted_at || BLOCKED_POST_TYPES.has(root.post_type)) return null
    if (post.post_type === 'comment' && targets[index]!.predicate === 'hide') {
      if (!post.root_post_id) return null
      return {
        id: root.id,
        placeholder: getCommentPlaceholderState(post, viewer)
          ? { commentId: post.id, rootId: root.id }
          : null,
      }
    }
    return post.deleted_at ? null : { id: post.id, placeholder: null }
  })
  const visible = await canViewPostsBatch(
    viewer,
    candidates.flatMap(c => (c ? [c] : [])),
  )
  const replies = await commentsWithValidReplies(
    viewer,
    candidates.flatMap(c => (c?.placeholder && visible.get(c.id) ? [c.placeholder] : [])),
  )
  return candidates.map(
    c => !!c && !!visible.get(c.id) && (!c.placeholder || replies.has(c.placeholder.commentId)),
  )
}
