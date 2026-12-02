import type { TransactionQuery } from '@data-stores/psql'
import type {
  OperationalTombstoneCandidate,
  OperationalTombstoneCursor,
  OperationalTombstonePageResult,
} from './cleanup-operational-tombstone-types.mts'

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
  // Text transport preserves PostgreSQL's microseconds, unlike node-postgres Date parsing.
  // lock-reason: prevents: cascading away a remote Follow that commits mid-retention; writer: inbound Follow from a remote actor.
  // lock-reason: prevents: unbounded SET NULL of newly attached hostname dependents after the capped drain; writer: hostname-block descendant attachment and penalty creation.
  let rows: OperationalTombstoneCandidate[]
  if (family === 'remote_actors') {
    // Advance the bounded keyset over protected cache rows too. Child references are
    // checked only by DELETE, after the raw page has already been capped.
    ;({ rows } = await query<OperationalTombstoneCandidate>(
      hasCursor
        ? `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, source.fetched_at::text AS position_at
     FROM remote_actors source
     WHERE source.fetched_at < $1::timestamptz
       AND source.deleted_at IS NULL
       AND (source.fetched_at, source.id) >
       ($2::timestamptz, $3::uuid)
     ORDER BY source.fetched_at, source.id
     LIMIT $4
     FOR UPDATE OF source SKIP LOCKED`
        : `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, source.fetched_at::text AS position_at
     FROM remote_actors source
     WHERE source.fetched_at < $1::timestamptz
       AND source.deleted_at IS NULL
     ORDER BY source.fetched_at, source.id
     LIMIT $2
     FOR UPDATE OF source SKIP LOCKED`,
      parameters,
    ))
  } else if (family === 'feed_hostname_blocks') {
    ;({ rows } = await query<OperationalTombstoneCandidate>(
      hasCursor
        ? `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, source.lifted_at::text AS position_at
     FROM url_hostname_blocks source
     WHERE source.lifted_at < $1::timestamptz
       AND source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NOT NULL
       AND (source.lifted_at, source.id) >
       ($2::timestamptz, $3::uuid)
     ORDER BY source.lifted_at, source.id
     LIMIT $4
     FOR UPDATE OF source SKIP LOCKED`
        : `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, source.lifted_at::text AS position_at
     FROM url_hostname_blocks source
     WHERE source.lifted_at < $1::timestamptz
       AND source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NOT NULL
     ORDER BY source.lifted_at, source.id
     LIMIT $2
     FOR UPDATE OF source SKIP LOCKED`,
      parameters,
    ))
  } else {
    ;({ rows } = await query<OperationalTombstoneCandidate>(
      hasCursor
        ? `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, source.lifted_at::text AS position_at
     FROM url_hostname_blocks source
     WHERE source.lifted_at < $1::timestamptz
       AND source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NULL
       AND (source.lifted_at, source.id) >
       ($2::timestamptz, $3::uuid)
     ORDER BY source.lifted_at, source.id
     LIMIT $4
     FOR UPDATE OF source SKIP LOCKED`
        : `/* no-mistakes: deadlock-safe -- each fixed family locks one ordered indexed page with SKIP LOCKED, then deletes that page in the same transaction. */
     /* listOperationalTombstoneCandidates */
     SELECT source.id, source.lifted_at::text AS position_at
     FROM url_hostname_blocks source
     WHERE source.lifted_at < $1::timestamptz
       AND source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NULL
     ORDER BY source.lifted_at, source.id
     LIMIT $2
     FOR UPDATE OF source SKIP LOCKED`,
      parameters,
    ))
  }
  return rows
}

export async function deleteUnreferencedTombstonePage(
  query: TransactionQuery,
  family: 'activitypub_post_likes' | 'app_attestation_keys',
  cutoff: Date,
  limit: number,
): Promise<OperationalTombstonePageResult> {
  // Collect the bounded IDs first so generic plans use primary-key probes for the delete.
  const { rows } =
    family === 'activitypub_post_likes'
      ? await query<OperationalTombstoneCandidate>(
          `/* deleteUnreferencedTombstonePage */
     WITH deleted AS (
       DELETE FROM activitypub_post_likes source
       WHERE source.id = ANY(ARRAY(
         /* listOperationalTombstoneCandidates */
         SELECT source.id FROM activitypub_post_likes source
         WHERE source.deleted_at < $1::timestamptz
           AND source.deleted_at IS NOT NULL
         ORDER BY source.deleted_at, source.id
         LIMIT $2
       ))
       AND source.deleted_at < $1::timestamptz
       AND source.deleted_at IS NOT NULL
       RETURNING source.id, source.deleted_at AS position_at
     )
     SELECT deleted.id, deleted.position_at::text AS position_at
     FROM deleted ORDER BY deleted.position_at, deleted.id`,
          [cutoff, limit],
        )
      : await query<OperationalTombstoneCandidate>(
          `/* deleteUnreferencedTombstonePage */
     WITH deleted AS (
       DELETE FROM app_attestation_keys source
       WHERE source.id = ANY(ARRAY(
         /* listOperationalTombstoneCandidates */
         SELECT source.id FROM app_attestation_keys source
         WHERE COALESCE(source.last_used_at, uuid_extract_timestamp(source.id)) < $1::timestamptz
           AND TRUE
         ORDER BY COALESCE(source.last_used_at, uuid_extract_timestamp(source.id)), source.id
         LIMIT $2
       ))
       AND COALESCE(source.last_used_at, uuid_extract_timestamp(source.id)) < $1::timestamptz
       AND TRUE
       RETURNING source.id, COALESCE(source.last_used_at, uuid_extract_timestamp(source.id)) AS position_at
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
