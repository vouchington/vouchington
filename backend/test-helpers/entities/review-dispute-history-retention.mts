import { write } from '@data-stores/psql'
import { createMonthlyPartitions } from '@vouchington/postgres/partitions'
import sql from 'sql-template-strings'

const table = 'review_dispute_lifecycle_changes'

export async function createTestReviewDisputeHistoryMonth(monthStart: Date): Promise<void> {
  await createMonthlyPartitions(write, {
    tables: [{ table, pastMonths: 0, futureMonths: 0 }],
    baseDate: monthStart,
  })
}

export async function readTestReviewDisputeHistory(disputeId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* readTestReviewDisputeHistory */
    SELECT id FROM review_dispute_lifecycle_changes
    WHERE review_dispute_id = ${disputeId} ORDER BY id`)
  return rows.map(row => row.id)
}
