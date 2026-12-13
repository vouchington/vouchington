import { runCleanupPage } from '@data-stores/psql/cleanup-page'
import { write, type TransactionQuery } from '@data-stores/psql'
import {
  deleteExpiredOAuthRetentionTokens,
  lockExpiredOAuthRetentionFamilies,
} from './retention-tokens.mts'

export type OAuthAuthorizationServerRetentionResult = {
  deleted: number
  hasMore: boolean
}

const OAUTH_RETENTION_DELETE_ORDER = [
  'oauth_authorization_requests',
  'oauth_authorization_codes',
  'oauth_access_tokens',
  'oauth_refresh_token_families',
] as const

type ExpiringOAuthTable = (typeof OAUTH_RETENTION_DELETE_ORDER)[number] | 'oauth_refresh_tokens'
type RetentionWindow = { lowerBoundDate?: Date; now: Date }

export async function deleteExpiredOAuthAuthorizationServerArtifacts(
  batchSize: number,
  options: { lowerBoundDate?: Date; now?: Date; maxBatches?: number } = {},
): Promise<OAuthAuthorizationServerRetentionResult> {
  const maxBatches = options.maxBatches ?? 1
  if (!Number.isSafeInteger(maxBatches) || maxBatches < 1)
    throw new RangeError('maxBatches must be a positive safe integer')
  const budget = batchSize * maxBatches
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || !Number.isSafeInteger(budget))
    throw new RangeError('OAuth artifact retention requires a positive safe integer budget')
  const window = { lowerBoundDate: options.lowerBoundDate, now: options.now ?? new Date() }
  const share = Math.floor(budget / OAUTH_RETENTION_DELETE_ORDER.length)
  const remainder = budget % OAUTH_RETENTION_DELETE_ORDER.length
  const allowances = OAUTH_RETENTION_DELETE_ORDER.map(
    (_, index) => share + (index === 0 ? remainder : 0),
  )
  let deleted = 0
  let phase = 0
  let redistributing = false
  let lastBatchFull = false
  async function drainBatch(query: TransactionQuery) {
    let remaining = batchSize
    while (remaining > 0) {
      if (phase === OAUTH_RETENTION_DELETE_ORDER.length) {
        if (redistributing) break
        redistributing = true
        phase = 0
      }
      const table = OAUTH_RETENTION_DELETE_ORDER[phase]!
      const limit = redistributing ? remaining : Math.min(remaining, allowances[phase]!)
      if (limit === 0) {
        phase++
        continue
      }
      // oxlint-disable-next-line no-await-in-loop -- each phase shares this batch's row cap
      const count = await (table === 'oauth_refresh_token_families'
        ? deleteExpiredFamilyPhaseRows(query, window, limit) // no-mistakes-disable-line query-reached-per-item: this transaction's physical row budget bounds the family phase
        : deleteExpiredRows(query, table, window, limit))
      remaining -= count
      if (!redistributing) allowances[phase]! -= count
      // A short positive delete can expose the next refresh-chain root in this transaction.
      // Keep spending this phase's reserved share; only an empty read exhausts the phase.
      if (redistributing || count === 0 || allowances[phase] === 0) phase++
    }
    return remaining
  }
  for (let batch = 0; batch < maxBatches && deleted < budget; batch++) {
    // oxlint-disable-next-line no-await-in-loop -- only committed pages consume the deletion budget
    const remaining = await runCleanupPage(drainBatch) // no-mistakes-disable-line query-reached-per-item: each capped batch must commit and release locks before the next page.
    if (remaining === undefined) return { deleted, hasMore: true }
    deleted += batchSize - remaining
    lastBatchFull = remaining === 0
    if (redistributing) phase = 0
    if (remaining === batchSize) break
  }
  return {
    deleted,
    hasMore: deleted === budget || lastBatchFull || (await hasRemainingExpiredArtifacts(window)),
  }
}

async function deleteExpiredFamilyPhaseRows(
  query: TransactionQuery,
  window: RetentionWindow,
  limit: number,
): Promise<number> {
  const familyIds = await lockExpiredOAuthRetentionFamilies(query, window, limit)
  // Expired-family access children precede refresh children in FK order, then empty families.
  let deleted = await deleteExpiredOAuthRetentionTokens(
    query,
    'oauth_access_tokens',
    window,
    limit,
    familyIds,
    false,
  )
  if (deleted < limit)
    deleted += await deleteExpiredOAuthRetentionTokens(
      query,
      'oauth_refresh_tokens',
      window,
      limit - deleted,
      familyIds,
      false,
    )
  if (deleted < limit) deleted += await deleteEmptyFamilies(query, familyIds, limit - deleted)
  if (deleted < limit)
    deleted += await deleteExpiredOAuthRetentionTokens(
      query,
      'oauth_refresh_tokens',
      window,
      limit - deleted,
      [],
    )
  return deleted
}

async function deleteExpiredRows(
  query: TransactionQuery,
  table: ExpiringOAuthTable,
  window: RetentionWindow,
  limit: number,
): Promise<number> {
  if (table === 'oauth_access_tokens' || table === 'oauth_refresh_tokens')
    return deleteExpiredOAuthRetentionTokens(
      query,
      table,
      window,
      limit,
      await lockExpiredOAuthRetentionFamilies(query, window, limit),
    )
  const params = [window.now, window.lowerBoundDate ?? null, limit]
  const result =
    table === 'oauth_authorization_requests'
      ? await query(
          `/* deleteExpiredOAuthAuthorizationServerArtifacts:oauth_authorization_requests */
     DELETE FROM oauth_authorization_requests AS target WHERE target.id IN (
       SELECT artifact.id FROM oauth_authorization_requests AS artifact
       WHERE artifact.expires_at <= $1 AND ($2::timestamptz IS NULL OR artifact.expires_at >= $2)
       ORDER BY artifact.expires_at, artifact.id LIMIT $3
     ) AND target.expires_at <= $1 AND ($2::timestamptz IS NULL OR target.expires_at >= $2)`,
          params,
        )
      : table === 'oauth_authorization_codes'
        ? await query(
            `/* deleteExpiredOAuthAuthorizationServerArtifacts:oauth_authorization_codes */
     DELETE FROM oauth_authorization_codes AS target WHERE target.id IN (
       SELECT artifact.id FROM oauth_authorization_codes AS artifact
       WHERE artifact.expires_at <= $1 AND ($2::timestamptz IS NULL OR artifact.expires_at >= $2)
       ORDER BY artifact.expires_at, artifact.id LIMIT $3
     ) AND target.expires_at <= $1 AND ($2::timestamptz IS NULL OR target.expires_at >= $2)`,
            params,
          )
        : await query(
            `/* deleteExpiredOAuthAuthorizationServerArtifacts:oauth_refresh_token_families */
     DELETE FROM oauth_refresh_token_families AS target WHERE target.id IN (
       SELECT artifact.id FROM oauth_refresh_token_families AS artifact
       WHERE artifact.expires_at <= $1 AND ($2::timestamptz IS NULL OR artifact.expires_at >= $2)
       ORDER BY artifact.expires_at, artifact.id LIMIT $3
     ) AND target.expires_at <= $1 AND ($2::timestamptz IS NULL OR target.expires_at >= $2)`,
            params,
          )
  return result.rowCount ?? 0
}

async function deleteEmptyFamilies(
  query: TransactionQuery,
  familyIds: readonly string[],
  limit: number,
): Promise<number> {
  if (familyIds.length === 0) return 0
  // Lock first, then check children in a fresh statement snapshot. FK inserts cannot race the delete.
  const result = await query(
    `/* deleteEmptyOAuthFamilies */ DELETE FROM oauth_refresh_token_families AS family
     WHERE family.id IN (SELECT id FROM unnest($1::uuid[]) AS candidate(id) LIMIT $2)
       AND NOT EXISTS (SELECT 1 FROM oauth_access_tokens WHERE refresh_family_id = family.id)
       AND NOT EXISTS (SELECT 1 FROM oauth_refresh_tokens WHERE family_id = family.id)`,
    [familyIds, limit],
  )
  return result.rowCount ?? 0
}

async function hasRemainingExpiredArtifacts(window: RetentionWindow): Promise<boolean> {
  const result = await write<{ has_more: boolean }>(
    `/* hasRemainingExpiredOAuthArtifacts */
     SELECT EXISTS (SELECT 1 FROM oauth_authorization_requests WHERE expires_at <= $1 AND ($2::timestamptz IS NULL OR expires_at >= $2))
       OR EXISTS (SELECT 1 FROM oauth_authorization_codes WHERE expires_at <= $1 AND ($2::timestamptz IS NULL OR expires_at >= $2))
       OR EXISTS (SELECT 1 FROM oauth_access_tokens WHERE expires_at <= $1 AND ($2::timestamptz IS NULL OR expires_at >= $2))
       OR EXISTS (SELECT 1 FROM oauth_refresh_token_families WHERE expires_at <= $1 AND ($2::timestamptz IS NULL OR expires_at >= $2))
       OR EXISTS (SELECT 1 FROM oauth_refresh_tokens WHERE expires_at <= $1 AND ($2::timestamptz IS NULL OR expires_at >= $2))
       AS has_more`,
    [window.now, window.lowerBoundDate ?? null],
  )
  return result.rows[0]?.has_more ?? false
}
