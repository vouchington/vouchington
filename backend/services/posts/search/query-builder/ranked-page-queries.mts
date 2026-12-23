import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Followed authors, or everyone else, as a keyed probe on the viewer's follow relation. Anonymous
 * posts always count as everyone else, because ranking them higher would reveal who wrote them.
 */
export function buildFollowingPhaseFilter(
  userId: string,
  phase: 'followed' | 'other',
): SQLStatement {
  const followedAuthor = sql`(NOT posts.is_anonymous AND EXISTS (
    SELECT 1
    FROM relation__user__follow__user viewer_following
    WHERE viewer_following.subject_id = ${userId}
      AND viewer_following.object_id = posts.created_by_id
      AND viewer_following.deleted_at IS NULL
  ))`
  return phase === 'followed' ? followedAuthor : sql`NOT `.append(followedAuthor)
}
