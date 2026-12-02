import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import {
  buildMonthlyPartitionName,
  createMonthlyPartitions,
  retireMonthlyPartition,
} from '@vouchington/postgres/partitions'
import sql from 'sql-template-strings'

const table = 'review_dispute_lifecycle_changes'

export async function testReviewDisputeHistoryMonthExists(
  monthStart: Date,
  query: QueryExecutor = write,
): Promise<boolean> {
  const partition = buildMonthlyPartitionName(
    table,
    monthStart.getUTCFullYear(),
    monthStart.getUTCMonth() + 1,
  )
  const { rows } = await query<{ exists: boolean }>(sql`
    /* testReviewDisputeHistoryMonthExists */
    SELECT to_regclass(${partition}) IS NOT NULL AS exists
  `)
  return rows[0]!.exists
}

export async function createTestReviewDisputeHistoryMonth(
  monthStart: Date,
  query: QueryExecutor = write,
): Promise<void> {
  if (await testReviewDisputeHistoryMonthExists(monthStart, query)) {
    throw new Error(`Review dispute history test month already exists: ${monthStart.toISOString()}`)
  }
  await createMonthlyPartitions(query, {
    tables: [{ table, pastMonths: 0, futureMonths: 0 }],
    baseDate: monthStart,
  })
}

/** Dispose only the synthetic month reserved by the test. */
export async function dropTestReviewDisputeHistoryMonth(monthStart: Date): Promise<void> {
  const year = monthStart.getUTCFullYear()
  const month = monthStart.getUTCMonth() + 1
  await using transaction = await beginTransaction()
  await retireMonthlyPartition(transaction, {
    table,
    partitionName: buildMonthlyPartitionName(table, year, month),
    year,
    month,
    dropPriority: 0,
  })
  await transaction.commit()
}

export async function readTestReviewDisputeHistory(disputeId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* readTestReviewDisputeHistory */
    SELECT id FROM review_dispute_lifecycle_changes
    WHERE review_dispute_id = ${disputeId} ORDER BY id`)
  return rows.map(row => row.id)
}
