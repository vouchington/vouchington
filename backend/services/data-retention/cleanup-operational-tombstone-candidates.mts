import type { TransactionQuery } from '@data-stores/psql'
import type {
  OperationalTombstoneCandidate,
  OperationalTombstoneCursor,
  OperationalTombstonePageResult,
} from './cleanup-operational-tombstone-types.mts'

const PLANS = {
  activitypub_post_likes: {
    position: 'source.deleted_at',
    predicate: 'source.deleted_at IS NOT NULL',
    guard: '',
    table: 'activitypub_post_likes',
  },
  remote_actors: {
    position: 'source.fetched_at',
    predicate: 'source.deleted_at IS NULL',
    guard: ` AND NOT EXISTS (SELECT 1 FROM relation__remote_actor__follow__user relation WHERE relation.subject_id = source.id)
         AND NOT EXISTS (SELECT 1 FROM activitypub_post_likes like_row WHERE like_row.remote_actor_id = source.id)`,
    table: 'remote_actors',
  },
  feed_hostname_blocks: {
    position: 'source.lifted_at',
    predicate: 'source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NOT NULL',
    guard: '',
    table: 'url_hostname_blocks',
  },
  other_hostname_blocks: {
    position: 'source.lifted_at',
    predicate: 'source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NULL',
    guard: '',
    table: 'url_hostname_blocks',
  },
  app_attestation_keys: {
    position: 'COALESCE(source.last_used_at, uuid_extract_timestamp(source.id))',
    predicate: 'TRUE',
    guard: '',
    table: 'app_attestation_keys',
  },
} as const

export type GenericFamily = keyof typeof PLANS

export function operationalTombstoneTable(family: GenericFamily) {
  return PLANS[family].table
}

export type CursoredOperationalTombstoneFamily =
  | 'remote_actors'
  | 'feed_hostname_blocks'
  | 'other_hostname_blocks'

export async function listCandidates(
  query: TransactionQuery,
  family: CursoredOperationalTombstoneFamily,
  cutoff: Date,
  limit: number,
  cursor: OperationalTombstoneCursor,
): Promise<OperationalTombstoneCandidate[]> {
  const hasCursor = Boolean(cursor.cursor_at && cursor.cursor_record_id)
  const parameters: unknown[] = hasCursor
    ? [cutoff, cursor.cursor_at, cursor.cursor_record_id, limit]
    : [cutoff, limit]
  const plan = PLANS[family]
  // Text transport preserves PostgreSQL's microseconds, unlike node-postgres Date parsing.
  // lock-reason: prevents: cascading away a remote Follow that commits mid-retention; writer: inbound Follow from a remote actor.
  // lock-reason: prevents: unbounded SET NULL of newly attached hostname dependents after the capped drain; writer: hostname-block descendant attachment and penalty creation.
  // Advance the bounded keyset over protected cache rows too. Child references are
  // checked only by DELETE, after the raw page has already been capped.
  const { rows } = await query<OperationalTombstoneCandidate>(
    hasCursor
      ? `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, ${plan.position}::text AS position_at
     FROM ${plan.table} source
     WHERE ${plan.position} < $1::timestamptz
       AND ${plan.predicate}
       AND (${plan.position}, source.id) >
       ($2::timestamptz, $3::uuid)
     ORDER BY ${plan.position}, source.id
     LIMIT $4
     FOR UPDATE OF source SKIP LOCKED`
      : `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, ${plan.position}::text AS position_at
     FROM ${plan.table} source
     WHERE ${plan.position} < $1::timestamptz
       AND ${plan.predicate}
     ORDER BY ${plan.position}, source.id
     LIMIT $2
     FOR UPDATE OF source SKIP LOCKED`,
    parameters,
  )
  return rows
}

export async function deleteUnreferencedTombstonePage(
  query: TransactionQuery,
  family: 'activitypub_post_likes' | 'app_attestation_keys',
  cutoff: Date,
  limit: number,
): Promise<OperationalTombstonePageResult> {
  // Collect the bounded IDs first so generic plans use primary-key probes for the delete.
  const plan = PLANS[family]
  const { rows } = await query<OperationalTombstoneCandidate>(
    `/* deleteUnreferencedTombstonePage */
     WITH deleted AS (
       DELETE FROM ${plan.table} source
       WHERE source.id = ANY(ARRAY(
         /* listOperationalTombstoneCandidates */
         SELECT source.id FROM ${plan.table} source
         WHERE ${plan.position} < $1::timestamptz
           AND ${plan.predicate}
         ORDER BY ${plan.position}, source.id
         LIMIT $2
       ))
       AND ${plan.position} < $1::timestamptz
       AND ${plan.predicate}
       RETURNING source.id, ${plan.position} AS position_at
     )
     SELECT deleted.id, deleted.position_at::text AS position_at
     FROM deleted ORDER BY deleted.position_at, deleted.id`,
    [cutoff, limit],
  )
  // Only rows returned by DELETE count toward a full page.
  const last = rows[limit - 1]
  const continuation = last ? { at: last.position_at, id: last.id } : null
  return { deleted: rows.length, hasMore: continuation !== null, continuation, stalled: false }
}

export async function deleteOperationalTombstonePage(
  query: TransactionQuery,
  family: CursoredOperationalTombstoneFamily,
  ids: readonly string[],
  cutoff: Date,
): Promise<number> {
  const plan = PLANS[family]
  const { rowCount } = await query(
    `/* deleteOperationalTombstonePage */
     DELETE FROM ${plan.table} source
     WHERE source.id = ANY($1::uuid[]) AND ${plan.position} < $2::timestamptz
       AND ${plan.predicate}${plan.guard}`,
    [ids, cutoff],
  )
  return rowCount ?? 0
}
