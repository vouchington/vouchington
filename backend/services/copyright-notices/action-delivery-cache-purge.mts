import { read, write } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import onError from '@modules/on-error'
import { runSequentially } from '@modules/utils/run-sequentially'
import { sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import sql from 'sql-template-strings'
import { invalidateCopyrightLegalRemovalSurfaces } from './action-delivery-cache.mts'
import { toCopyrightSweepIdPage, type CopyrightSweepIdPage } from './sweep-id-pages.mts'

const RETRY_BASE_SECONDS = 60
const RETRY_MAX_SECONDS = 60 * 60
const LEASE_SECONDS = 5 * 60

/**
 * Records a purge as owed. Call it inside the transaction that commits the public projection
 * change or its receipt, so no crash can keep that commit and lose the purge.
 */
export async function insertCopyrightCachePurgeInTransaction(
  input: { intentId: string; isLegalRemoval: boolean },
  query: TransactionQuery,
): Promise<void> {
  await query(sql`/* insertCopyrightCachePurgeInTransaction */
    INSERT INTO copyright_notice_cache_purge_work_items (
      copyright_notice_action_work_item_id, is_legal_removal
    )
    VALUES (${input.intentId}, ${input.isLegalRemoval})
  `)
}

/**
 * Runs one owed purge if it is due and unleased. Starting an attempt moves the next one back, so a
 * failure or a crash leaves the purge owed until its delay passes. A repeat is harmless.
 *
 * `now` is only the cutoff for what counts as due, such as the start of a long sweep. The lease and
 * the next delay run from the database clock at the claim.
 */
export async function runCopyrightCachePurge(purgeId: string, now?: Date): Promise<boolean> {
  const { rows } = await write<{
    placement_id: string
    is_legal_removal: boolean
    lease_token: string
  }>(sql`/* runCopyrightCachePurge:claim */
    UPDATE copyright_notice_cache_purge_work_items purge
    SET attempt_count = purge.attempt_count + 1,
      lease_token = uuidv7(),
      lease_expires_at = clock_timestamp() + make_interval(secs => ${LEASE_SECONDS}),
      available_at = clock_timestamp() + make_interval(
        secs => LEAST(
          ${RETRY_MAX_SECONDS}::double precision,
          ${RETRY_BASE_SECONDS} * power(2, LEAST(purge.attempt_count, 30))
        )
      )
    FROM copyright_notice_action_work_items intent
    JOIN copyright_restrictions restriction ON restriction.id = intent.copyright_restriction_id
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    WHERE purge.id = ${purgeId} AND purge.completed_at IS NULL
      AND purge.available_at <= COALESCE(${now ?? null}::timestamptz, clock_timestamp())
      AND (purge.lease_expires_at IS NULL
        OR purge.lease_expires_at <= COALESCE(${now ?? null}::timestamptz, clock_timestamp()))
      AND intent.id = purge.copyright_notice_action_work_item_id
    RETURNING target.placement_id, purge.is_legal_removal, purge.lease_token
  `)
  const purge = rows[0]
  if (!purge) return false
  try {
    await invalidateCopyrightLegalRemovalSurfaces({
      placement_id: purge.placement_id,
      action: purge.is_legal_removal ? 'withhold' : 'restore',
    })
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 4096)
    await write(sql`/* runCopyrightCachePurge:failure */
      UPDATE copyright_notice_cache_purge_work_items
      SET last_error_message = ${message || 'Cache purge failed.'},
        lease_token = NULL, lease_expires_at = NULL
      WHERE id = ${purgeId} AND completed_at IS NULL AND lease_token = ${purge.lease_token}
    `)
    throw err
  }
  await write(sql`/* runCopyrightCachePurge:complete */
    UPDATE copyright_notice_cache_purge_work_items
    SET completed_at = clock_timestamp(), last_error_message = NULL,
      lease_token = NULL, lease_expires_at = NULL
    WHERE id = ${purgeId} AND completed_at IS NULL AND lease_token = ${purge.lease_token}
  `)
  return true
}

/**
 * The first attempt at what an intent's run has just committed. Every purge stays owed until it
 * succeeds, so a failure here is only reported and never changes the run's outcome.
 */
export async function attemptCopyrightCachePurges(intentId: string): Promise<void> {
  const report = (err: unknown) => onError(err instanceof Error ? err : new Error(String(err)))
  try {
    // One run owes at most a denial's purge and an outcome's.
    const { rows } = await write<{ id: string }>(sql`/* attemptCopyrightCachePurges */
      SELECT id FROM copyright_notice_cache_purge_work_items
      WHERE copyright_notice_action_work_item_id = ${intentId} AND completed_at IS NULL
        AND attempt_count = 0
      ORDER BY id LIMIT 5
    `)
    await runSequentially(rows.map(row => () => runCopyrightCachePurge(row.id).catch(report)))
  } catch (err) {
    report(err)
  }
}

/**
 * The oldest unleased purges due at `now`. An attempt takes its row out of this set, by its lease
 * while it runs or after it stops, and by its later next time after it fails, so every page starts
 * at the front and needs no cursor; the returned one only marks that more remain.
 */
export async function searchDueCopyrightCachePurgeIds(
  options: { now: Date; limit?: number; ids?: readonly string[] } & QueryOptions,
): Promise<CopyrightSweepIdPage> {
  const limit = options.limit ?? 100
  if (options.ids?.length === 0) return toCopyrightSweepIdPage([], limit)
  if (options.ids)
    observeSharedDbScope('searchDueCopyrightCachePurgeIds', sharedDbIdsScope(options.ids))
  const statement = sql`/* searchDueCopyrightCachePurgeIds */
    SELECT id
    FROM copyright_notice_cache_purge_work_items
    WHERE completed_at IS NULL AND available_at <= ${options.now}
      AND (lease_expires_at IS NULL OR lease_expires_at <= ${options.now})`
  if (options.ids) statement.append(sql` AND id = ANY(${options.ids}::uuid[])`)
  statement.append(sql`
    ORDER BY available_at, id LIMIT ${limit + 1}`)
  const { rows } = await read<{ id: string }>(statement, options)
  return toCopyrightSweepIdPage(rows, limit)
}
