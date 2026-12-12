import type { TransactionQuery } from '@data-stores/psql'

// Privacy changes apply even while an eval rollout is paused.
export async function hideDeletedEvalSource(query: TransactionQuery, postId: string) {
  await query(
    `/* hideDeletedEvalSource */
     UPDATE eval_cases SET source_deleted_at = CURRENT_TIMESTAMP
     WHERE source_post_id = $1 AND source_deleted_at IS NULL`,
    [postId],
  )
}

export async function anonymizeEvalActor(query: TransactionQuery, userId: string) {
  await query(
    `/* anonymizeEvalActor */
     WITH cleared_sets AS (
       UPDATE eval_sets SET created_by_id = NULL WHERE created_by_id = $1
     )
     UPDATE eval_cases SET added_by_id = NULL WHERE added_by_id = $1`,
    [userId],
  )
}
