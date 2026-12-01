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
function cleanupStatement(cleanup: PreDetachReferenceCleanup, partitionName: string): string {
  const annotation = `/* ${cleanup.annotation} */`
  const table = assertSafeSqlIdentifier(cleanup.table)
  if (cleanup.action === 'set-null') {
    const column = assertSafeSqlIdentifier(cleanup.column)
    return `${annotation}
        UPDATE ${table} SET ${column} = NULL
        WHERE ${column} IN (SELECT id FROM ${partitionName})`
  }
  const match = cleanup.columns
    .map(
      ([column, parentColumn]) =>
        `entity.${assertSafeSqlIdentifier(column)} = chunk.${assertSafeSqlIdentifier(parentColumn)}`,
    )
    .join(' AND ')
  return `${annotation}
      DELETE FROM ${table} AS entity
      USING ${partitionName} AS chunk
      WHERE ${match}`
}

/** Partition retirement must perform app-specific referential actions: DROP does not fire them. */
export async function beforeRetireMonthlyPartition(
  query: QueryExecutor,
  partition: ExpiredMonthlyPartition,
): Promise<void> {
  const table = assertSafeSqlIdentifier(partition.table)
  const partitionName = assertSafeSqlIdentifier(partition.partitionName)
  const cleanups = PARTITION_DROP_POLICIES[table]?.preDetachReferenceCleanups ?? []
  // Declaration order; each statement takes row locks only.
  await cleanups.reduce(
    (previous, cleanup) => previous.then(() => query(cleanupStatement(cleanup, partitionName))),
    Promise.resolve<unknown>(undefined),
  )
  if (table === 'crawls') {
    // Also handles chunks whose partition was retained after an earlier retirement failure.
    // Row deletion cascades to embedding batch entities before the crawls parent is detached.
    await query(`/* retireMonthlyPartition:deleteCrawlChunks */
      DELETE FROM crawl_chunks WHERE crawl_id IN (SELECT id FROM ${partitionName})`)
  }
}
