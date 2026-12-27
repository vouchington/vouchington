import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordModeratorAction } from '@services/moderator-actions'
import { createCodedError } from '@vouchington/sentry'
import { CONFLICT } from '@modules/on-error/error-codes'
import sql from 'sql-template-strings'
import { applyPublicationOverride } from './platform-override.mts'

/** Called after delete authorization, including the delegated write checks. */
export async function unpublishOnDelete(
  query: TransactionQuery,
  actorId: string,
  communityId: string,
  postId: string,
  delegated: boolean,
) {
  // lock-reason: prevents: deleting a publication while its review changes; writer: community publication moderation.
  const { rows } = await query<{
    held: boolean
    removed: boolean
    same_removal: boolean | null
    published: boolean
  }>(sql`/* unpublishOnDelete */
    SELECT review.automod_action = 'hold' AND review.approved_at IS NULL AND review.rejected_at IS NULL AS held,
      review.unpublished_at IS NOT NULL AS removed,
      review.unpublished_at = (
        SELECT observed.unpublished_at FROM community_post_reviews observed
        WHERE observed.post_id = ${postId} AND observed.community_id = ${communityId}
      ) AS same_removal,
      review.approved_at IS NOT NULL AND post.approved_at IS NOT NULL AS published
    FROM posts post JOIN community_post_reviews review ON review.post_id = post.id
    WHERE post.id = ${postId} AND post.deleted_at IS NULL AND review.community_id = ${communityId}
    FOR NO KEY UPDATE OF post, review`)
  const state = rows[0]
  // The unlocked subquery sees the statement snapshot. The locked row can instead
  // reflect a removal committed while we waited. Only a separate Delete may proceed.
  if (state?.removed) {
    if (delegated || !state.same_removal)
      throw createCodedError(409, 'Community post review changed concurrently', CONFLICT)
    return false
  }
  if (!state?.published && !state?.held) return false
  const reasonCode = 'staff_unpublished'
  await applyPublicationOverride(
    query,
    actorId,
    communityId,
    postId,
    {
      action: state.held ? 'reject' : 'unpublish',
      reasonCode,
      trainingEvidence: delegated ? 'agent' : 'staff_or_user',
    },
    null,
    delegated,
  )
  await recordModeratorAction(
    actorId,
    {
      actionType: 'remove',
      communityId,
      postId,
      reason: reasonCode,
    },
    { query },
  )
  registerPostCommitAction(query, async () => {
    void enqueueRefreshTopHashtags()
  })
  return true
}
