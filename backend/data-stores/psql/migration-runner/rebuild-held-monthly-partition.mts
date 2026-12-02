import {
  assertSafeSqlIdentifier,
  expectedMonthlyPartitionBound,
  parseMonthlyPartitionName,
  retireMonthlyPartition,
} from '@vouchington/postgres/partitions'
import type { PartitionDropPolicy } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import { beforeRetireMonthlyPartition } from './before-retire-monthly-partition.mts'
import {
  createProtectedRowsTableSql,
  inFlightSources,
  legalHoldSources,
  unprotectedRowProbeSql,
} from './held-row-sources.mts'
import type { PartitionDropCandidate } from './partition-drop-guard.mts'

const PROTECTED_ROWS_TABLE = 'rebuild_held_partition_rows'
const CASE_CLOCKS_TABLE = 'rebuild_held_copyright_case_clocks'

/**
 * A past-retention child that a hold keeps is rebuilt around the rows still protected, so rows no
 * hold protects leave on the retirement schedule instead of staying until the hold ends.
 *
 * The caller owns the transaction, which already holds the parent and child ACCESS EXCLUSIVE and
 * the hold-writer locks, and has just seen the hold refusal. The protected rows go to a
 * transaction-local temporary table. After ordinary retirement, the replacement receives them
 * while detached and is attached with the same bounds. Null means every row is protected.
 * `held-rows-over-cap` leaves the child whole.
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
  const sources = [...legalHoldSources(table, policy), ...inFlightSources(policy, referenceDate)]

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

  const comparesCaseClocks = table === 'copyright_notice_lifecycle_changes'
  if (comparesCaseClocks) {
    await transaction(`/* rebuildHeldPartition:snapshotCaseClocks */
      CREATE TEMP TABLE ${CASE_CLOCKS_TABLE} ON COMMIT DROP AS
      SELECT DISTINCT copy.copyright_notice_id AS id,
        pg_catalog.timestamptz_send(notice.last_legal_activity_at) AS legal_clock
      FROM ${PROTECTED_ROWS_TABLE} AS copy
      JOIN copyright_notices AS notice ON notice.id = copy.copyright_notice_id`)
  }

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
    CREATE TABLE ${partition} (LIKE ${table} INCLUDING ALL)`)
  // A detached table inherits no insert triggers. Replaying stored rows is maintenance;
  // in particular, it must not record a new legal activity on a live copyright case.
  const columnList = columns.join(', ')
  await transaction(
    `/* rebuildHeldPartition:insertProtected */
    INSERT INTO ${partition} (${columnList}) SELECT ${columnList} FROM ${PROTECTED_ROWS_TABLE}`,
  )
  await transaction(`/* rebuildHeldPartition:attachChild */
    ALTER TABLE ${table} ATTACH PARTITION ${partition} ${expectedMonthlyPartitionBound(parsed.year, parsed.month)}`)
  // Compare the row text by id (including types such as json with no equality operator)
  // and the exact clock bytes for every live case referenced by a restored lifecycle row.
  const copyRow = `ROW(${columns.map(column => `copy.${column}`).join(', ')})::text`
  const restoredRow = `ROW(${columns.map(column => `restored.${column}`).join(', ')})::text`
  const caseClockDifferences = comparesCaseClocks
    ? `UNION ALL
    SELECT 'parent case legal clock' AS change FROM ${CASE_CLOCKS_TABLE} AS snapshot
    LEFT JOIN copyright_notices AS notice ON notice.id = snapshot.id
    WHERE pg_catalog.timestamptz_send(notice.last_legal_activity_at)
      IS DISTINCT FROM snapshot.legal_clock`
    : ''
  const { rows: differing } = await transaction<{ change: string }>(
    `/* rebuildHeldPartition:compareRestored */
    SELECT 'protected row' AS change FROM ${PROTECTED_ROWS_TABLE} AS copy
    FULL JOIN ${partition} AS restored ON restored.id = copy.id
    WHERE copy.id IS NULL OR restored.id IS NULL OR ${copyRow} IS DISTINCT FROM ${restoredRow}
    ${caseClockDifferences}
    LIMIT 1`,
  )
  if (differing[0]) throw new Error(`Rebuilt ${partition} changed a ${differing[0].change}`)
  return 'compacted'
}
