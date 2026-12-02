import {
  assertSafeSqlIdentifier,
  expectedMonthlyPartitionBound,
  parseMonthlyPartitionName,
  retireMonthlyPartition,
} from '@vouchington/postgres/partitions'
import {
  AI_USAGE_RECORDS,
  type PartitionDropPolicy,
} from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import {
  prepareAiUsagePartitionRetirement,
  restoreAiUsageReplayKeys,
} from './ai-usage-partition-retirement.mts'
import { beforeRetireMonthlyPartition } from './before-retire-monthly-partition.mts'
import {
  createProtectedRowsTableSql,
  inFlightSources,
  legalHoldSources,
  unprotectedRowProbeSql,
} from './held-row-sources.mts'
import type { PartitionDropCandidate } from './partition-drop-guard.mts'

const PROTECTED_ROWS_TABLE = 'rebuild_held_partition_rows'

/**
 * Rebuild a past-retention child around the rows its protection predicates still keep.
 *
 * The caller owns the transaction, which already holds the parent and child ACCESS EXCLUSIVE and
 * any policy-specific writer locks, and has just seen the protection refusal. The protected rows go to a
 * transaction-local temporary table, the child retires through the ordinary path, and a new child
 * with the same name and bounds receives them. Null means the partition holds no unprotected row; `held-rows-over-cap` means more protected
 * rows than `maxHeldRows`, so nothing changed and unheld rows stay until the cap is raised.
 */
export async function rebuildHeldMonthlyPartition(
  transaction: QueryExecutor,
  candidate: PartitionDropCandidate,
  policy: PartitionDropPolicy,
  referenceDate: Date,
  maxHeldRows: number,
): Promise<'compacted' | 'held-rows-over-cap' | null> {
  const table = assertSafeSqlIdentifier(candidate.table)
  const partition = assertSafeSqlIdentifier(candidate.partition)
  const parsed = parseMonthlyPartitionName(candidate.partition)!
  const sources = [
    ...legalHoldSources(policy),
    ...inFlightSources(policy, referenceDate, candidate),
  ]

  const unprotected = await transaction(unprotectedRowProbeSql(partition, sources))
  if (unprotected.rows.length === 0) return null

  const { rows: columnRows } = await transaction<{ name: string }>(
    `/* rebuildHeldPartition:columns */
    SELECT attname::text AS name FROM pg_attribute
    WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''
    ORDER BY attnum`,
    [table],
  )
  const columns = columnRows.map(row => assertSafeSqlIdentifier(row.name))
  // The hard maximum plus one row proves the partition is over the cap without copying all of it.
  await transaction(
    createProtectedRowsTableSql(PROTECTED_ROWS_TABLE, partition, columns, sources),
    [maxHeldRows + 1],
  )
  const { rows: countRows } = await transaction<{ held: number }>(
    `/* rebuildHeldPartition:countProtected */
    SELECT count(*)::int AS held FROM ${PROTECTED_ROWS_TABLE}`,
  )
  const held = countRows[0]!.held
  if (held > maxHeldRows) return 'held-rows-over-cap'

  if (table === AI_USAGE_RECORDS)
    await prepareAiUsagePartitionRetirement(
      transaction,
      candidate,
      referenceDate,
      PROTECTED_ROWS_TABLE,
    )
  await retireMonthlyPartition(
    transaction,
    {
      table: candidate.table,
      partitionName: candidate.partition,
      year: parsed.year,
      month: parsed.month,
      dropPriority: 0,
    },
    beforeRetireMonthlyPartition,
  )
  await transaction(`/* rebuildHeldPartition:createChild */
    CREATE TABLE ${partition} PARTITION OF ${table} ${expectedMonthlyPartitionBound(parsed.year, parsed.month)}`)
  const columnList = columns.join(', ')
  await transaction(
    `/* rebuildHeldPartition:insertProtected */
    INSERT INTO ${table} (${columnList}) SELECT ${columnList} FROM ${PROTECTED_ROWS_TABLE}`,
  )
  // A trigger or default can change a value without changing the count. Compare each row's text
  // form by id (text works for types with no equality operator, such as json); a missing row on
  // either side or any differing value aborts the transaction and the partition stays whole.
  const copyRow = `ROW(${columns.map(column => `copy.${column}`).join(', ')})::text`
  const restoredRow = `ROW(${columns.map(column => `restored.${column}`).join(', ')})::text`
  const { rows: differing } = await transaction(
    `/* rebuildHeldPartition:compareRestored */
    SELECT 1 FROM ${PROTECTED_ROWS_TABLE} AS copy
    FULL JOIN ${partition} AS restored ON restored.id = copy.id
    WHERE copy.id IS NULL OR restored.id IS NULL OR ${copyRow} IS DISTINCT FROM ${restoredRow}
    LIMIT 1`,
  )
  if (differing.length > 0) throw new Error(`Rebuilt ${partition} changed a protected row`)
  if (table === AI_USAGE_RECORDS) await restoreAiUsageReplayKeys(transaction)
  return 'compacted'
}
