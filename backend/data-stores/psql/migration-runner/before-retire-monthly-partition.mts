import {
  assertSafeSqlIdentifier,
  type ExpiredMonthlyPartition,
} from '@vouchington/postgres/partitions'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import type { PreDetachReferenceCleanup } from '../config-driven/utils/partition-pre-detach-cleanups.mts'
import type { QueryExecutor } from '../types.mts'

// Generated, annotated statements are accepted here instead of one literal statement per operation:
// the list is closed and typed, and each annotation stays searchable as a plain string in
// partition-pre-detach-cleanups.mts, which the schema test checks against the foreign keys.
function cleanupStatement(
  cleanup: PreDetachReferenceCleanup,
  partitionName: string,
  parentKeyColumn: string,
): string {
  const annotation = `/* ${cleanup.annotation} */`
  const table = assertSafeSqlIdentifier(cleanup.table)
  if (cleanup.action === 'set-null') {
    const column = assertSafeSqlIdentifier(cleanup.column)
    return `${annotation}
        UPDATE ${table} SET ${column} = NULL
        WHERE ${column} IN (SELECT ${parentKeyColumn} FROM ${partitionName})`
  }
  const parentCols = [
    ...new Set(cleanup.columns.map(([, parentColumn]) => assertSafeSqlIdentifier(parentColumn))),
  ].join(', ')
  const match = cleanup.columns
    .map(
      ([column, parentColumn]) =>
        `entity.${assertSafeSqlIdentifier(column)} = parent.${assertSafeSqlIdentifier(parentColumn)}`,
    )
    .join(' AND ')
  return `${annotation}
      DELETE FROM ${table} AS entity
      USING (SELECT ${parentCols} FROM ${partitionName}) AS parent
      WHERE ${match}`
}

/** Partition retirement must perform app-specific referential actions: DROP does not fire them. */
export async function beforeRetireMonthlyPartition(
  query: QueryExecutor,
  partition: ExpiredMonthlyPartition,
): Promise<void> {
  const table = assertSafeSqlIdentifier(partition.table)
  const partitionName = assertSafeSqlIdentifier(partition.partitionName)
  const policy = PARTITION_DROP_POLICIES[table]
  const cleanups = policy?.preDetachReferenceCleanups ?? []
  if (cleanups.length === 0) return
  if (!policy?.partitionKeyColumn) {
    throw new Error(`Missing partitionKeyColumn in policy for ${table}`)
  }
  const parentKeyColumn = assertSafeSqlIdentifier(policy.partitionKeyColumn)
  // Declaration order; each statement takes row locks only.
  await cleanups.reduce(
    (previous, cleanup) =>
      previous.then(() => query(cleanupStatement(cleanup, partitionName, parentKeyColumn))),
    Promise.resolve<unknown>(undefined),
  )
}
