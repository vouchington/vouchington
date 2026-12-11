import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function readTestReviewDisputeHistory(disputeId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* readTestReviewDisputeHistory */
    SELECT id FROM review_dispute_lifecycle_changes
    WHERE review_dispute_id = ${disputeId} ORDER BY id`)
  return rows.map(row => row.id)
}
