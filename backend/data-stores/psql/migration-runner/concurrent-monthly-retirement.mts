import {
  assertSafeSqlIdentifier,
  expectedMonthlyPartitionBound,
  parseMonthlyPartitionName,
} from '@vouchington/postgres/partitions'
import type { PartitionDropPolicy } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import type { PartitionDropCandidate } from './partition-drop-guard.mts'

const CONCURRENT_RETIREMENT_TABLES: ReadonlySet<string> = new Set([
  'rss_feed_crawls',
  'topic_revisions',
  'post_revisions',
  'reporting_source_day_events',
  'session_referral_attributions',
])

export const CONCURRENT_RETIREMENT_MARKER = 'voucha: monthly partition retirement in progress'

export function canRetireMonthlyPartitionConcurrently(
  table: string,
  policy: PartitionDropPolicy | undefined,
): boolean {
  return Boolean(
    CONCURRENT_RETIREMENT_TABLES.has(table) &&
    policy &&
    !policy.legalHoldAccountColumn &&
    !policy.copyrightHistory &&
    !policy.reviewDisputeHistory &&
    !policy.inFlightPredicates?.length &&
    !policy.preDetachReferenceCleanups?.length,
  )
}

/** Use a writer outside a transaction so PostgreSQL can commit the pending detach. */
export async function retireMonthlyPartitionConcurrently(
  query: QueryExecutor,
  candidate: PartitionDropCandidate,
): Promise<void> {
  const table = assertSafeSqlIdentifier(candidate.table)
  const partition = assertSafeSqlIdentifier(candidate.partition)
  const month = parseMonthlyPartitionName(partition)
  if (
    !month ||
    month.table !== table ||
    candidate.upperBound?.getTime() !== Date.UTC(month.year, month.month, 1)
  ) {
    throw new Error(`Invalid retirement range for ${partition}`)
  }
  const {
    rows: [child],
  } = await query<{
    attached: boolean
    pending: boolean
    bound: string | null
    marked: boolean
    has_default: boolean
    is_partition: boolean
  }>(
    `/* concurrentMonthlyRetirement:state */
    SELECT inheritance.inhparent IS NOT NULL AS attached,
           inheritance.inhdetachpending AS pending,
           pg_get_expr(child.relpartbound, child.oid) AS bound,
           obj_description(child.oid, 'pg_class') = $3 AS marked,
           parent.partdefid <> 0 AS has_default,
           child.relispartition AS is_partition
    FROM pg_partitioned_table parent
    JOIN pg_class parent_relation ON parent_relation.oid = parent.partrelid
    JOIN pg_class child ON child.oid = to_regclass($2)
    LEFT JOIN pg_inherits inheritance
      ON inheritance.inhparent = parent.partrelid AND inheritance.inhrelid = child.oid
    WHERE parent.partrelid = to_regclass($1)
      AND child.relnamespace = to_regnamespace(current_schema())
      AND child.relnamespace = parent_relation.relnamespace
      AND child.relkind = 'r'`,
    [table, partition, CONCURRENT_RETIREMENT_MARKER],
  )
  if (!child) return
  if (child.attached) {
    if (child.bound !== expectedMonthlyPartitionBound(month.year, month.month) || child.has_default)
      throw new Error(`Concurrent retirement requires explicit monthly ranges for ${table}`)

    // The marker follows this relation through detach so the next sweep can finish the drop.
    if (!child.marked) {
      await query(`/* concurrentMonthlyRetirement:mark */
        COMMENT ON TABLE ${partition} IS '${CONCURRENT_RETIREMENT_MARKER}'`)
    }
    if (child.pending) {
      await query(`/* concurrentMonthlyRetirement:finalize */
        ALTER TABLE ${table} DETACH PARTITION ${partition} FINALIZE`)
    } else {
      await query(`/* concurrentMonthlyRetirement:detach */
        ALTER TABLE ${table} DETACH PARTITION ${partition} CONCURRENTLY`)
    }
  } else if (child.is_partition || !child.marked) {
    throw new Error(`Refusing to drop an unverified retirement child ${partition}`)
  }
  await query(`/* concurrentMonthlyRetirement:drop */ DROP TABLE IF EXISTS ${partition}`)
}
