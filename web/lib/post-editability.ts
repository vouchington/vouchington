import type { PostResponseBody } from '@/types/api-responses'

export type EditablePostType = 'review' | 'discussion' | 'experience' | 'article' | 'blog_post'

const EDITABLE_POST_TYPES: ReadonlySet<string> = new Set<EditablePostType>([
  'review',
  'discussion',
  'experience',
  'article',
  'blog_post',
])

/**
 * Returns true if the given post type supports editing (title, body, structured data).
 * Canonical single-source predicate shared across overflow-guard and edit-route factories.
 */
export function isEditablePostType(postType: string): postType is EditablePostType {
  return EDITABLE_POST_TYPES.has(postType)
}

/**
 * Whether community review leaves the post read-only: rejected, as its author sees it, or removed,
 * as a moderator sees it.
 */
export function isReadOnlyCommunityReview(
  state: PostResponseBody['community_review_state'],
): boolean {
  return state === 'community_removed' || state === 'community_rejected'
}
