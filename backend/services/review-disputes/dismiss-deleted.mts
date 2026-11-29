import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function dismissPendingDisputesForDeletedReview(postId: string): Promise<number> {
  const { rows } = await write(sql`/* dismissPendingDisputesForDeletedReview */
    WITH dismissed AS (
      // no-mistakes-disable-next-line postgres-bounded-statements -- Only unresolved disputes for the indexed deleted review are selected. The statement dismisses all of them and appends matching lifecycle events atomically. A cap could leave an open dispute for a deleted review.
      UPDATE review_disputes
      SET resolution_action = 'dismiss',
          resolved_at = NOW(),
          latest_lifecycle_change_id = uuidv7()
      WHERE post_id = ${postId}
        AND resolved_at IS NULL
      RETURNING id, latest_lifecycle_change_id, resolved_at
    ),
    inserted_changes AS (
      INSERT INTO review_dispute_lifecycle_changes (
        id, review_dispute_id, change_type, changed_by_id
      )
      SELECT latest_lifecycle_change_id, id, 'dismiss', NULL
      FROM dismissed
    )
    SELECT id FROM dismissed
  `)
  return rows.length
}
