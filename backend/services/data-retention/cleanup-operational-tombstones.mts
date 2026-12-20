/* oxlint-disable no-await-in-loop -- each capped page commits before the next keyset page. */
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { assertPositiveInteger, normalizePositiveInteger } from './normalize-positive-integer.mts'
import { cleanupDeletedConversationPage } from './cleanup-deleted-conversations.mts'
import {
  deleteUnreferencedTombstonePage,
  listCandidates,
  type CursoredOperationalTombstoneFamily,
} from './cleanup-operational-tombstone-candidates.mts'
import {
  detachHostnameBlockReferences,
  hasIncompleteHostnameCleanupRoot,
} from './cleanup-hostname-block-references.mts'
import { getPlanCutoffDate, PLANS, type Family } from './cleanup-operational-tombstone-plans.mts'
import type {
  OperationalTombstoneCleanupResult,
  OperationalTombstoneCursor,
  OperationalTombstonePageResult,
} from './cleanup-operational-tombstone-types.mts'

type CleanupOptions = {
  batchSize?: number
  maxBatches: number
  now?: Date
}

/** Each capped page commits; actor and hostname sweeps keep a persisted sweep position. */
export async function cleanupOperationalTombstones(
  family: Family,
  options: CleanupOptions,
): Promise<OperationalTombstoneCleanupResult> {
  return cleanupOperationalTombstonePages(family, options, beginTransaction)
}

/** Real page transaction composition, shared by production and strict owned-row fixture adapters. */
export async function cleanupOperationalTombstonePages(
  family: Family,
  options: CleanupOptions,
  openTransaction: typeof beginTransaction,
): Promise<OperationalTombstoneCleanupResult> {
  const batchSize = normalizePositiveInteger(options.batchSize, 500, 'batchSize')
  const maxBatches = assertPositiveInteger(options.maxBatches, 'maxBatches')
  let deleted = 0
  let hasMore = false
  let stalled = false
  let continuation: OperationalTombstoneCleanupResult['continuation'] = null
  for (let batch = 0; batch < maxBatches; batch += 1) {
    await using query = await openTransaction()
    const result = await cleanupOperationalTombstonePage(query, family, batchSize, options) // no-mistakes-disable-line query-reached-per-item: each physical capped page and cursor checkpoint commits before the next transaction
    await query.commit()
    deleted += result.deleted
    hasMore = result.hasMore
    stalled = result.stalled
    continuation = result.continuation
    if (!hasMore || result.stalled) break
  }
  return { deleted, hasMore, continuation, ...(stalled ? { stalled: true as const } : {}) }
}

export async function cleanupOperationalTombstonePage(
  query: TransactionQuery,
  family: Family,
  batchSize: number,
  options: Pick<CleanupOptions, 'now'>,
): Promise<OperationalTombstonePageResult> {
  if (family === 'deleted_conversations')
    return cleanupDeletedConversationPage(query, batchSize, options)
  const plan = PLANS[family]
  if (family === 'activitypub_post_likes' || family === 'app_attestation_keys')
    return deleteUnreferencedTombstonePage(
      query,
      family,
      getPlanCutoffDate(plan, options.now),
      batchSize,
    )

  const hostnameBlocks = family === 'feed_hostname_blocks' || family === 'other_hostname_blocks'

  await query(
    `/* ensureOperationalTombstoneCursor */
     INSERT INTO operational_tombstone_retention_cursors (cleanup_name)
     VALUES ($1) ON CONFLICT DO NOTHING`,
    [family],
  )
  const {
    rows: [cursor],
  } = await query<OperationalTombstoneCursor>(
    `/* readOperationalTombstoneCursor */
     SELECT cursor_at::text AS cursor_at, cursor_record_id, sweep_cutoff_at
     FROM operational_tombstone_retention_cursors
     WHERE cleanup_name = $1`,
    [family],
  )
  const cutoff = cursor.sweep_cutoff_at ?? getPlanCutoffDate(plan, options.now)
  // One root at a time: the same page budget first detaches its FK dependents.
  const pageSize = hostnameBlocks ? 1 : batchSize
  const page = await listCandidates(query, family, cutoff, pageSize, cursor)
  // Only a full page has a final budget slot. An empty follow-up clears the cursor.
  const last = page[pageSize - 1]
  const continuation = last ? { at: last.position_at, id: last.id } : null
  if (hostnameBlocks && page[0]) {
    if (await hasIncompleteHostnameCleanupRoot(query, page[0].id)) {
      await checkpointTombstoneCursor(query, family, cursor, continuation, cutoff)
      return { deleted: 0, hasMore: continuation !== null, continuation, stalled: false }
    }
    const references = await detachHostnameBlockReferences(query, page[0].id, batchSize)
    if (references.remain)
      return {
        deleted: 0,
        hasMore: true,
        continuation: { at: page[0].position_at, id: page[0].id },
        stalled: !references.progressed,
      }
  }
  const deleted = page.length
    ? await deleteOperationalTombstonePage(
        query,
        family,
        page.map(candidate => candidate.id),
        cutoff,
      )
    : 0
  await checkpointTombstoneCursor(query, family, cursor, continuation, cutoff)
  return {
    deleted,
    hasMore: continuation !== null,
    continuation,
    stalled: false,
  }
}

async function deleteOperationalTombstonePage(
  query: TransactionQuery,
  family: CursoredOperationalTombstoneFamily,
  ids: readonly string[],
  cutoff: Date,
): Promise<number> {
  if (family === 'remote_actors') {
    const { rowCount } = await query(
      `/* deleteOperationalTombstonePage */
       DELETE FROM remote_actors source
       WHERE source.id = ANY($1::uuid[]) AND source.fetched_at < $2::timestamptz AND source.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM relation__remote_actor__follow__user relation WHERE relation.subject_id = source.id)
         AND NOT EXISTS (SELECT 1 FROM activitypub_post_likes like_row WHERE like_row.remote_actor_id = source.id)`,
      [ids, cutoff],
    )
    return rowCount ?? 0
  }
  if (family === 'feed_hostname_blocks') {
    const { rowCount } = await query(
      `/* deleteOperationalTombstonePage */
       DELETE FROM url_hostname_blocks source
       WHERE source.id = ANY($1::uuid[]) AND source.lifted_at < $2::timestamptz
         AND source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NOT NULL`,
      [ids, cutoff],
    )
    return rowCount ?? 0
  }
  const { rowCount } = await query(
    `/* deleteOperationalTombstonePage */
     DELETE FROM url_hostname_blocks source
     WHERE source.id = ANY($1::uuid[]) AND source.lifted_at < $2::timestamptz
       AND source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS NULL`,
    [ids, cutoff],
  )
  return rowCount ?? 0
}

async function checkpointTombstoneCursor(
  query: TransactionQuery,
  family: Family,
  cursor: OperationalTombstoneCursor,
  continuation: OperationalTombstoneCleanupResult['continuation'],
  cutoff: Date,
): Promise<void> {
  await query(
    `/* checkpointOperationalTombstoneCursor */
     UPDATE operational_tombstone_retention_cursors
     SET cursor_at = $2::timestamptz, cursor_record_id = $3::uuid, sweep_cutoff_at = $4::timestamptz
     WHERE cleanup_name = $1
       AND cursor_at IS NOT DISTINCT FROM $5::timestamptz
       AND cursor_record_id IS NOT DISTINCT FROM $6::uuid
       AND sweep_cutoff_at IS NOT DISTINCT FROM $7::timestamptz`,
    [
      family,
      continuation?.at ?? null,
      continuation?.id ?? null,
      continuation ? cutoff : null,
      cursor.cursor_at,
      cursor.cursor_record_id,
      cursor.sweep_cutoff_at,
    ],
  )
}
