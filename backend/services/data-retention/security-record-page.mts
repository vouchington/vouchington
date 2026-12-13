import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { lockUsersForShare } from '@services/user-deletions/active-user-mutation-lock'
import { lockCopyrightRationaleRetentionPage } from '@services/copyright-notices/retention-erasure-preservation'
import { sourcePlan, type Source } from './security-record-plans.mts'

/** Run one cursor page inside the caller's transaction; the caller owns commit or rollback. */
export async function cleanupSecuritySourcePageInTransaction(
  query: TransactionQuery,
  source: Source,
  batchSize: number,
  now: Date,
): Promise<{ deleted: number; hasMore: boolean }> {
  // Each source pairs its table with a cursor key and preservation predicates used again at deletion.
  const plan = sourcePlan(source, now)
  const cutoffId = getMinUuidv7ForDate(plan.cutoffAt)
  await query(
    `/* ensureSecurityRetentionCursor */
     INSERT INTO security_retention_cleanup_cursors (source)
     VALUES ($1::security_retention_sources) ON CONFLICT (source) DO NOTHING`,
    [source],
  )
  const progress = await query<{ cursor_at: string | null; cursor_id: string | null }>(
    `/* lockSecurityRetentionCursor */
     SELECT cursor_at::text AS cursor_at, cursor_id FROM security_retention_cleanup_cursors
     WHERE source = $1::security_retention_sources FOR UPDATE`,
    [source],
  )
  const cursor = progress.rows[0]
  if (!cursor) throw new Error(`Security retention cursor missing for ${source}`)
  const idKeyed =
    source === 'oauth_events' ||
    source === 'oauth_native_mints' ||
    source === 'oauth_clients' ||
    source === 'copyright_rationales_attempts'
  const keyset = idKeyed
    ? '($2::uuid IS NULL OR target.id > $2::uuid)'
    : `($2::timestamptz IS NULL OR (${plan.keyAt}, target.id) > ($2::timestamptz, $3::uuid))`
  const order = idKeyed ? 'target.id' : `${plan.keyAt}, target.id`
  const needsAccountLocks =
    source === 'copyright_rationales_attempts' ||
    source === 'oauth_events' ||
    source === 'oauth_native_mints'
  const lockPage = !needsAccountLocks && !plan.recheckCutoffOnDelete
  const pageLimit = lockPage ? batchSize : batchSize + 1
  const pageParameters: unknown[] = idKeyed
    ? [cutoffId, cursor.cursor_id, pageLimit]
    : [plan.cutoffAt, cursor.cursor_at, cursor.cursor_id, pageLimit]
  const limitParameter = idKeyed ? '$3::integer' : '$4::integer'
  // lock-reason: when lockPage is true, the candidate lock prevents newly admitted OAuth client
  // authorizations from cascading outside the guarded cleanup page. Writer: OAuth authorization admission.
  const page = await query<{ id: string; key_at: string }>(
    `/* listSecurityRetentionPage:${source} */
     SELECT target.id, (${plan.keyAt})::text AS key_at
     FROM ${plan.table} target
     WHERE ${plan.predicate} AND ${keyset}
     ORDER BY ${order} LIMIT ${limitParameter}
     ${lockPage ? 'FOR UPDATE OF target SKIP LOCKED' : ''}`,
    pageParameters,
  )
  const scanned = page.rows.slice(0, batchSize)
  let selected = scanned
  if (needsAccountLocks && scanned.length > 0) {
    const scannedIds = scanned.map(row => row.id)
    const lockedIds =
      source === 'copyright_rationales_attempts'
        ? await lockCopyrightRationaleRetentionPage(query, scannedIds)
        : await lockOAuthRetentionPageAccounts(
            query,
            source === 'oauth_events'
              ? 'oauth_authorization_server_events'
              : 'oauth_native_session_token_mints',
            scannedIds,
          )
    selected = scanned.filter(row => lockedIds.has(row.id))
  }
  if (source === 'oauth_events') {
    // The trigger accepts only old, nonessential events inside this transaction.
    await query(
      `/* authorizeOAuthEventRetention */ SELECT set_config('app.oauth_event_retention_cutoff', $1, true)`,
      [plan.cutoffAt.toISOString()],
    )
  }
  if (source === 'oauth_native_mints') {
    await query(
      `/* authorizeNativeMintRetention */ SELECT set_config('app.oauth_native_mint_retention_cutoff', $1, true)`,
      [plan.cutoffAt.toISOString()],
    )
  }
  if (source === 'copyright_rationales_attempts') {
    await query(
      `/* authorizeCopyrightRationaleRetention */ SELECT set_config('app.copyright_rationale_retention_cutoff', $1, true)`,
      [plan.cutoffAt.toISOString()],
    )
  }
  let deleted = 0
  if (selected.length > 0) {
    const deleteParameters: unknown[] = [selected.map(row => row.id)]
    if (plan.deletePredicateUsesCutoff || plan.recheckCutoffOnDelete)
      deleteParameters.push(plan.cutoffAt)
    const deletePredicate = plan.recheckCutoffOnDelete
      ? `${plan.keyAt} < $2::timestamptz`
      : (plan.deletePredicate ?? 'TRUE')
    const result = await query(
      `/* deleteSecurityRetentionPage:${source} */
       DELETE FROM ${plan.table} target
       WHERE target.id = ANY($1::uuid[]) AND ${deletePredicate}`,
      deleteParameters,
    )
    deleted = result.rowCount ?? 0
  }
  // ast-grep-ignore: pagination-no-exact-limit-has-next -- this sweep can confirm a full locked page with an empty continuation instead of locking a lookahead row.
  const hasMore = page.rows.length === pageLimit
  const last = hasMore ? scanned.at(-1)! : null
  await query(
    `/* checkpointSecurityRetentionCursor */
     UPDATE security_retention_cleanup_cursors
     SET cursor_at = $2::timestamptz, cursor_id = $3::uuid
     WHERE source = $1::security_retention_sources`,
    [source, last?.key_at ?? null, last?.id ?? null],
  )
  return { deleted, hasMore }
}

/** Hold placement locks the account row `FOR NO KEY UPDATE`; retention takes `FOR SHARE` on it. */
async function lockOAuthRetentionPageAccounts(
  query: TransactionQuery,
  table: 'oauth_authorization_server_events' | 'oauth_native_session_token_mints',
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  const accounts = await query<{ user_id: string }>(
    table === 'oauth_authorization_server_events'
      ? `/* listOAuthRetentionPageAccounts */
     SELECT DISTINCT user_id FROM oauth_authorization_server_events
     WHERE id = ANY($1::uuid[]) AND user_id IS NOT NULL ORDER BY user_id`
      : `/* listOAuthRetentionPageAccounts */
     SELECT DISTINCT user_id FROM oauth_native_session_token_mints
     WHERE id = ANY($1::uuid[]) AND user_id IS NOT NULL ORDER BY user_id`,
    [ids],
  )
  // lock-reason: prevents: deleting OAuth records after a concurrent preservation hold commits; writer: account preservation hold placement.
  await lockUsersForShare(
    query,
    accounts.rows.map(account => account.user_id),
  )
  const locked = await query<{ id: string }>(
    table === 'oauth_authorization_server_events'
      ? `/* lockOAuthRetentionPageRows */
     SELECT id FROM oauth_authorization_server_events
     WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE SKIP LOCKED`
      : `/* lockOAuthRetentionPageRows */
     SELECT id FROM oauth_native_session_token_mints
     WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE SKIP LOCKED`,
    [ids],
  )
  return new Set(locked.rows.map(row => row.id))
}
