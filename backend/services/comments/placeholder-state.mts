import { read } from '@data-stores/psql'
import { isModerationStaff } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import { getCommentLookDownLimits } from './placeholder-config.mts'
import { buildLookDownKeepLateral } from './placeholder-sql.mts'

/**
 * Whether a placeholder should be returned: a valid reply sits below it within the look-down
 * limits, or a limit ended the search without an answer. Hide is ignored on purpose.
 */
export async function commentPlaceholderHasValidReply(
  viewer: PrivateUser | null,
  rootId: string,
  commentId: string,
): Promise<boolean> {
  return (await commentsWithValidReplies(viewer, [{ rootId, commentId }])).has(
    commentId.toLowerCase(),
  )
}

export async function commentsWithValidReplies(
  viewer: PrivateUser | null,
  comments: readonly { rootId: string; commentId: string }[],
): Promise<Set<string>> {
  if (!comments.length) return new Set()
  const eligibility = {
    currentUserId: viewer?.id ?? null,
    isModerationStaff: isModerationStaff(viewer),
  }
  const query = sql`/* commentPlaceholderHasValidReply */
    SELECT c.id FROM unnest(${comments.map(c => c.commentId)}::uuid[], ${comments.map(c => c.rootId)}::uuid[]) AS c(id, root_id)
    `.append(
    buildLookDownKeepLateral('c.id', sql`c.root_id`, eligibility, getCommentLookDownLimits()),
  ).append(sql`
    WHERE look_down_result.keep`)
  const { rows } = await read<{ id: string }>(query.text, query.values)
  return new Set(rows.map(row => row.id))
}
