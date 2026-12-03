import {
  assertSafeSqlIdentifier,
  buildMonthlyPartitionName,
  filterRetainedMonthlyPartitionTables,
  parseMonthlyPartitionName,
} from '@vouchington/postgres/partitions'
import { ALL_MONTHLY_PARTITION_TABLES } from '../config-driven/utils/partition-config.mts'
import { write } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { CONCURRENT_RETIREMENT_MARKER } from './concurrent-monthly-retirement.mts'
import type { PartitionDropCandidate, PartitionDropRefusal } from './partition-drop-guard.mts'

export type PartitionCleanupCursor = { priority: number; partition: string }
export type PartitionDropOutcome = {
  table: string
  partition: string
  outcome: 'dropped' | 'compacted' | 'refused'
  reason?: PartitionDropRefusal | 'lock-contention' | 'retirement-error' | 'held-rows-over-cap'
  /** The configured cap a `held-rows-over-cap` refusal exceeded; raising it lets cleanup proceed. */
  maxHeldRows?: number
}
export type PartitionCleanupPage = {
  outcomes: PartitionDropOutcome[]
  hasMore: boolean
  nextCursor?: PartitionCleanupCursor
}
const MAX_PARTITION_CLEANUP_LIMIT = 50

export async function listMonthlyDropCandidates(
  query: QueryExecutor = write,
  limit: number = MAX_PARTITION_CLEANUP_LIMIT,
  after?: PartitionCleanupCursor,
): Promise<{
  candidates: PartitionDropCandidate[]
  hasMore: boolean
  nextCursor?: PartitionCleanupCursor
}> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PARTITION_CLEANUP_LIMIT)
    throw new Error('Monthly partition page limit is outside the supported range')
  const managed = filterRetainedMonthlyPartitionTables(ALL_MONTHLY_PARTITION_TABLES)
  const { rows } = await query<{ parent_table: string; partition_table: string; priority: number }>(
    `/* listMonthlyDropCandidates */
      SELECT parent.relname::text AS parent_table,
             child.relname::text AS partition_table,
             managed.priority
      FROM UNNEST($1::text[], $2::integer[]) AS managed(table_name, priority)
      JOIN pg_class AS parent ON parent.relname = managed.table_name
      JOIN pg_namespace AS namespace ON namespace.oid = parent.relnamespace
      JOIN LATERAL (
        SELECT attached.relname
        FROM pg_inherits AS inheritance
        JOIN pg_class AS attached ON attached.oid = inheritance.inhrelid
        WHERE inheritance.inhparent = parent.oid
        UNION ALL
        SELECT detached.relname
        FROM pg_class AS detached
        JOIN pg_description AS marker ON marker.objoid = detached.oid
        WHERE detached.relnamespace = parent.relnamespace
          AND detached.relkind = 'r' AND NOT detached.relispartition
          AND starts_with(detached.relname::text, parent.relname::text || '__p_')
          AND marker.classoid = 'pg_class'::regclass AND marker.objsubid = 0
          AND marker.description = $6
      ) AS child ON true
      WHERE namespace.nspname = current_schema()
        AND child.relname::text LIKE parent.relname::text || '__p_%'
        AND (managed.priority, child.relname::text) > ($3::integer, $4::text)
      ORDER BY managed.priority, child.relname::text
      LIMIT $5`,
    [
      managed.map(config => assertSafeSqlIdentifier(config.table)),
      managed.map(config => config.dropPriority ?? 2),
      after?.priority ?? -1,
      after?.partition ?? '',
      limit + 1,
      CONCURRENT_RETIREMENT_MARKER,
    ],
  )
  const hasMore = rows.length > limit
  const selected = rows.slice(0, limit)
  const next = selected.at(-1)
  return {
    candidates: selected.flatMap(row => {
      const parsed = parseMonthlyPartitionName(row.partition_table)
      if (!parsed || parsed.table !== row.parent_table) return []
      return [
        {
          table: row.parent_table,
          partition: row.partition_table,
          upperBound: new Date(Date.UTC(parsed.year, parsed.month, 1)),
        },
      ]
    }),
    hasMore,
    ...(next && {
      nextCursor: { priority: next.priority, partition: next.partition_table },
    }),
  }
}

/** A fold knows its completed month, so its continuation checks only that attached child. */
export async function listAttachedMonthlyDropCandidate(
  table: string,
  monthStart: Date,
  query: QueryExecutor,
): Promise<PartitionDropCandidate[]> {
  if (!ALL_MONTHLY_PARTITION_TABLES.some(config => config.table === table)) {
    throw new Error(`Not a managed monthly partition parent: ${table}`)
  }
  const safeTable = assertSafeSqlIdentifier(table)
  const partition = assertSafeSqlIdentifier(
    buildMonthlyPartitionName(table, monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1),
  )
  const { rows } = await query<{ attached: boolean }>(
    `/* listAttachedMonthlyDropCandidate */
      SELECT EXISTS (
        SELECT 1 FROM pg_inherits AS inheritance
        JOIN pg_class AS parent ON parent.oid = inheritance.inhparent
        JOIN pg_namespace AS namespace ON namespace.oid = parent.relnamespace
        WHERE inheritance.inhparent = to_regclass($1)
          AND inheritance.inhrelid = to_regclass($2)
          AND namespace.nspname = current_schema()
        LIMIT 1
      ) AS attached`,
    [safeTable, partition],
  )
  return rows[0]?.attached
    ? [
        {
          table,
          partition,
          upperBound: new Date(
            Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1),
          ),
        },
      ]
    : []
}
