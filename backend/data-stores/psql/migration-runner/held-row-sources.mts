import { assertSafeSqlIdentifier } from '@vouchington/postgres/partitions'
import {
  MCP_CALL_AUDIT,
  REVIEW_DISPUTE_HISTORY,
  type PartitionDropPolicy,
} from '../config-driven/utils/partition-drop-policies.mts'
import {
  REVIEW_DISPUTE_HOLD_KEY_SOURCES,
  reviewDisputePendingKeys,
} from './review-dispute-history-retirement.mts'
import { copyrightCaseHoldSources } from './copyright-history-hold-sources.mts'

/**
 * One way a history row is protected: its `column` value appears among the `keys`, a query
 * returning one `key` column. The retirement refusal probes and the rebuild's held-row copy both
 * read these, so a row a hold protects is refused on and carried over by the same definition.
 */
export type ProtectionSource = { column: string; keys: string }

/** Accounts under an active legal preservation hold. */
export const ACCOUNT_HOLD_KEYS = `SELECT hold.account_user_id AS key
    FROM user_legal_preservation_holds hold
    WHERE hold.released_at IS NULL`

/** Every active-hold source the policy declares; each makes retirement refuse as `legal-hold`. */
export function legalHoldSources(table: string, policy: PartitionDropPolicy): ProtectionSource[] {
  return [
    ...(policy.legalHoldAccountColumn
      ? [
          {
            column: assertSafeSqlIdentifier(policy.legalHoldAccountColumn),
            keys: ACCOUNT_HOLD_KEYS,
          },
        ]
      : []),
    ...(policy.reviewDisputeHistory
      ? REVIEW_DISPUTE_HOLD_KEY_SOURCES.map(keys => ({ column: 'review_dispute_id', keys }))
      : []),
    ...(policy.copyrightHistory ? copyrightHistoryHoldSources(table) : []),
  ]
}

function copyrightHistoryHoldSources(table: string): ProtectionSource[] {
  return table === 'copyright_repeat_infringer_reviews'
    ? [{ column: 'account_user_id', keys: ACCOUNT_HOLD_KEYS }]
    : copyrightCaseHoldSources(table)
}

/** The status and retirement checks use the same keys as the held-row copy. */
export function copyrightHistoryHoldProbe(table: string, partitionName: string): string {
  const partition = assertSafeSqlIdentifier(partitionName)
  return copyrightHistoryHoldSources(table)
    .map(
      source => `EXISTS (
      SELECT 1 FROM (${source.keys}) AS source
      JOIN ${partition} AS candidate_row ON candidate_row.${source.column} = source.key
      LIMIT 1)`,
    )
    .join(' OR ')
}

/** Sources that keep rows without a hold (refused on as `in-flight`); a rebuild keeps them too. */
export function inFlightSources(
  policy: PartitionDropPolicy,
  referenceDate: Date,
): ProtectionSource[] {
  return policy.reviewDisputeHistory
    ? [{ column: 'review_dispute_id', keys: reviewDisputePendingKeys(referenceDate) }]
    : []
}

/** Seek the first indexed account at or after each hold, then compare it outside LIMIT. */
export function legalHoldAccountProbe(partition: string, column: string): string {
  return `SELECT 1 FROM (${ACCOUNT_HOLD_KEYS}) AS hold
    JOIN LATERAL (
      SELECT candidate_row.${column} AS held_account_user_id
      FROM ${partition} AS candidate_row
      WHERE candidate_row.${column} >= hold.key
      ORDER BY candidate_row.${column}, candidate_row.id
      LIMIT 1
    ) AS held_row ON held_row.held_account_user_id = hold.key
    LIMIT 1`
}

/**
 * Tables whose held child is rebuilt around its protected rows. Not the transition histories: their
 * BEFORE INSERT triggers reproject post_author_user_id from posts.created_by_id (reassigned to the
 * deleted user on author deletion) and the clearance transparency community from posts.community_id,
 * so reinserting a held row would rewrite it. Those children stay whole while a hold lasts.
 */
const REBUILDABLE_HELD_TABLES: ReadonlySet<string> = new Set([
  REVIEW_DISPUTE_HISTORY,
  MCP_CALL_AUDIT,
])

export function canRebuildHeldPartition(table: string, policy: PartitionDropPolicy | undefined) {
  return Boolean(
    policy &&
    (policy.copyrightHistory ||
      (REBUILDABLE_HELD_TABLES.has(table) && policy.legalHoldAccountColumn)) &&
    !policy.mustBeEmpty &&
    !(policy.inFlightPredicates?.length ?? 0),
  )
}

/** Ids of the child's rows any source protects; the child identifier is validated by the caller. */
function protectedIdsSql(partition: string, sources: readonly ProtectionSource[]): string {
  return sources
    .map(
      source => `SELECT candidate_row.id FROM ${partition} AS candidate_row
      JOIN (${source.keys}) AS source ON candidate_row.${source.column} = source.key`,
    )
    .join('\n      UNION\n      ')
}

/** The protected rows, at most `$1`, with the caller binding the hard maximum plus one. */
export function protectedRowsSelectSql(
  partition: string,
  columns: readonly string[],
  sources: readonly ProtectionSource[],
): string {
  const list = columns.map(column => assertSafeSqlIdentifier(column)).join(', ')
  return `SELECT ${list} FROM ${partition}
    WHERE id IN (
      ${protectedIdsSql(partition, sources)}
    )
    ORDER BY id
    LIMIT $1`
}

/** Copies the protected rows into a transaction-local table. */
export function createProtectedRowsTableSql(
  tableName: string,
  partition: string,
  columns: readonly string[],
  sources: readonly ProtectionSource[],
): string {
  return `/* rebuildHeldPartition:copyProtected */
    CREATE TEMP TABLE ${assertSafeSqlIdentifier(tableName)} ON COMMIT DROP AS
    ${protectedRowsSelectSql(partition, columns, sources)}`
}

/** True when some row has no hold and no in-flight reason to stay. */
export function unprotectedRowProbeSql(
  partition: string,
  sources: readonly ProtectionSource[],
): string {
  const absent = sources.map(
    source => `NOT EXISTS (SELECT 1 FROM (${source.keys}) AS source
      WHERE source.key = candidate_row.${source.column})`,
  )
  return `/* rebuildHeldPartition:probeUnprotected */
    SELECT 1 FROM ${partition} AS candidate_row
    WHERE ${absent.join('\n      AND ')}
    LIMIT 1`
}
