import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function dismissPendingDisputesForDeletedReview(
  postId: string,
  options?: QueryOptions,
): Promise<number> {
  const { rows } = await write(
    sql`/* dismissPendingDisputesForDeletedReview */
    WITH dismissed AS (
      -- no-mistakes-disable-next-line postgres-bounded-statements -- The post index scopes the deletion effect. Every pending dispute for the deleted review must be dismissed and produce its lifecycle change in this statement.
      UPDATE review_disputes
      SET resolution_action = 'dismiss',
          resolved_at = NOW()
      WHERE post_id = ${postId}
        AND resolved_at IS NULL
      RETURNING id
    ),
    inserted_changes AS (
      INSERT INTO review_dispute_lifecycle_changes (
        review_dispute_id, change_type, changed_by_id
      )
      SELECT id, 'dismiss', NULL
      FROM dismissed
    )
    SELECT id FROM dismissed
  `,
    options,
  )
  return rows.length
}
