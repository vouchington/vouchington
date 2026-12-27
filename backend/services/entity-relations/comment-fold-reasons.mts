import { read } from '@data-stores/psql'
import type { CommunityMemberRole } from '@voucha/types/entities/community'
import type { Post } from '@voucha/types/entities/post'
import sql from 'sql-template-strings'

type Comment = Pick<Post, 'id' | 'created_by_id' | 'is_anonymous' | 'placeholder_state'>

/** Key by comment, since one author can have both named and anonymous replies on this page. */
export async function getCommentFoldReasons(
  currentUserId: string,
  comments: Comment[],
  role: CommunityMemberRole | null,
) {
  const reasons = new Map<string, 'blocked' | 'muted'>()
  if (role === 'moderator' || role === 'owner') return reasons
  const authorByComment = new Map<string, string>()
  for (const comment of comments) {
    if (!comment.is_anonymous && !comment.placeholder_state && comment.created_by_id) {
      authorByComment.set(comment.id, comment.created_by_id)
    }
  }
  const authorIds = [...new Set(authorByComment.values())]
  if (!authorIds.length) return reasons
  const query = sql`/* getCommentFoldReasons */
    SELECT object_id, 'blocked' AS reason FROM relation__user__block__user
    WHERE subject_id = ${currentUserId} AND object_id = ANY(${authorIds}::uuid[]) AND deleted_at IS NULL
    UNION ALL
    SELECT object_id, 'muted' AS reason FROM relation__user__mute__user
    WHERE subject_id = ${currentUserId} AND object_id = ANY(${authorIds}::uuid[]) AND deleted_at IS NULL`
  const { rows } = await read<{ object_id: string; reason: 'blocked' | 'muted' }>(query)
  const byAuthor = new Map<string, 'blocked' | 'muted'>()
  for (const row of rows) {
    if (byAuthor.get(row.object_id) !== 'blocked') byAuthor.set(row.object_id, row.reason)
  }
  for (const [id, author] of authorByComment) {
    const reason = byAuthor.get(author)
    if (reason) reasons.set(id, reason)
  }
  return reasons
}
