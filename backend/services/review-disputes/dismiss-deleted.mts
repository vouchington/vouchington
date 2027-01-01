import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function dismissPendingDisputesForDeletedReview(postId: string): Promise<number> {
  const { rowCount } = await write(sql`/* dismissPendingDisputesForDeletedReview */
    WITH dismissed AS (
      UPDATE review_disputes
      SET lifecycle_revision_token = uuidv7(),
          resolution_action = 'dismiss',
          resolved_at = NOW()
      WHERE post_id = ${postId}
        AND resolved_at IS NULL
      RETURNING id, lifecycle_revision_token
    )
    INSERT INTO review_dispute_lifecycle_changes (
      id, review_dispute_id, change_type, changed_by_id
    )
    SELECT lifecycle_revision_token, id, 'dismiss', NULL FROM dismissed
  `)
  return rowCount ?? 0
}
