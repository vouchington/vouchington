import { beginTransaction, read } from '@data-stores/psql'
import type { DataRetentionLimits } from './config.mts'
import { resolveFriendReferencePage } from '@services/oauth-accounts/resolve-friend-reference-page'

const providers = ['facebook', 'github', 'x'] as const
type FriendProvider = (typeof providers)[number]
type Phase = 'erase' | 'resolve'
type Page = { deleted: number; resolved: number; worked: boolean; hasMore: boolean }

/** Account markers are the durable cursor; each transaction touches at most one edge page. */
export async function cleanupOAuthFriendEdgeWork(
  limits: DataRetentionLimits,
  now = new Date(),
  scope: { provider?: FriendProvider; phase?: Phase; accountId?: string } = {},
) {
  if (!Number.isSafeInteger(limits.batchSize) || limits.batchSize < 1) {
    throw new RangeError('Friend edge cleanup requires a positive batchSize')
  }
  if (!Number.isSafeInteger(limits.maxBatches) || limits.maxBatches < 1) {
    throw new RangeError('Friend edge cleanup requires a positive maxBatches')
  }
  const phases: readonly Phase[] = scope.phase ? [scope.phase] : ['erase', 'resolve']
  const buckets = providers.flatMap(provider => {
    if (scope.provider && provider !== scope.provider) return []
    return phases.map(phase => ({ provider, phase }))
  })
  const start = Math.floor(now.getTime() / 86_400_000) % buckets.length
  let deleted = 0
  let resolved = 0
  let empty = 0
  /* oxlint-disable no-await-in-loop -- each iteration commits one bounded edge page. */
  for (let index = 0; index < limits.maxBatches && empty < buckets.length; index++) {
    const bucket = buckets[(start + index) % buckets.length]!
    // no-mistakes-disable-next-line query-reached-per-item: Each transaction locks one account, applies one edge page and updates its generation marker before the scheduler can revisit that bucket.
    const page = await cleanupOAuthFriendEdgePage(
      bucket.provider,
      bucket.phase,
      limits.batchSize,
      now,
      scope.accountId,
    )
    deleted += page.deleted
    resolved += page.resolved
    empty = page.worked ? 0 : empty + 1
  }
  /* oxlint-enable no-await-in-loop */
  return { deleted, resolved, hasMore: await hasPendingOAuthFriendEdgeWork(now, scope) }
}

async function cleanupOAuthFriendEdgePage(
  provider: FriendProvider,
  phase: Phase,
  batchSize: number,
  now = new Date(),
  accountId?: string,
): Promise<Page> {
  if (!providers.includes(provider) || (phase !== 'erase' && phase !== 'resolve')) {
    throw new Error('Invalid friend edge work bucket')
  }
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new RangeError('Friend edge page requires a positive batchSize')
  }
  const accountTable = `${provider}_accounts`
  const friendTable = `${provider}_friends`
  const sourceId = `${provider}_account_id`
  const targetId = `friend_${provider}_account_id`
  const accountFilter = accountId ? 'AND id = $2::uuid' : ''
  const accountParameters = accountId ? [now, accountId] : [now]
  await using query = await beginTransaction()
  // lock-reason: prevents: retaining or erasing edges from the wrong linkage generation; writer: OAuth provider unlink and relink.
  if (phase === 'erase') {
    const { rows } = await query<{ id: string; cutoff: string }>(
      `/* lockUnlinkedFriendEdgeAccount */
       /* deadlock-safe: one account lock by invalidation clock and id; child edge pages use SKIP LOCKED. */
       SELECT id, friend_edges_invalidated_at::text AS cutoff
       FROM ${accountTable}
       WHERE friend_edges_invalidated_at IS NOT NULL
         AND friend_edges_invalidated_at < $1::timestamptz
         AND friend_edges_cleanup_completed_at IS DISTINCT FROM friend_edges_invalidated_at
         ${accountFilter}
       ORDER BY friend_edges_invalidated_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      accountParameters,
    )
    const account = rows[0]
    if (!account) return { deleted: 0, resolved: 0, worked: false, hasMore: false }
    const outgoing = await query(
      `/* eraseUnlinkedOutgoingFriendEdges */ WITH candidates AS (
         SELECT id FROM ${friendTable}
         WHERE ${sourceId} = $1::uuid AND last_observed_at <= $2::timestamptz
         ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
       ) DELETE FROM ${friendTable} target USING candidates WHERE target.id = candidates.id`,
      [account.id, account.cutoff, batchSize],
    )
    const outgoingDeleted = outgoing.rowCount ?? 0
    const incoming =
      outgoingDeleted < batchSize
        ? await query(
            `/* eraseUnlinkedIncomingFriendEdges */ WITH candidates AS (
               SELECT id FROM ${friendTable}
               WHERE ${targetId} = $1::uuid AND last_observed_at <= $2::timestamptz
               ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
             ) DELETE FROM ${friendTable} target USING candidates WHERE target.id = candidates.id`,
            [account.id, account.cutoff, batchSize - outgoingDeleted],
          )
        : null
    const { rows: remaining } = await query<{ more: boolean }>(
      provider === 'facebook'
        ? `/* hasUnlinkedFriendEdges */ SELECT
         EXISTS (SELECT 1 FROM facebook_friends WHERE facebook_account_id = $1::uuid
                 AND last_observed_at <= $2::timestamptz)
         OR EXISTS (SELECT 1 FROM facebook_friends WHERE friend_facebook_account_id = $1::uuid
                    AND last_observed_at <= $2::timestamptz) AS more`
        : provider === 'github'
          ? `/* hasUnlinkedFriendEdges */ SELECT
         EXISTS (SELECT 1 FROM github_friends WHERE github_account_id = $1::uuid
                 AND last_observed_at <= $2::timestamptz)
         OR EXISTS (SELECT 1 FROM github_friends WHERE friend_github_account_id = $1::uuid
                    AND last_observed_at <= $2::timestamptz) AS more`
          : `/* hasUnlinkedFriendEdges */ SELECT
         EXISTS (SELECT 1 FROM x_friends WHERE x_account_id = $1::uuid
                 AND last_observed_at <= $2::timestamptz)
         OR EXISTS (SELECT 1 FROM x_friends WHERE friend_x_account_id = $1::uuid
                    AND last_observed_at <= $2::timestamptz) AS more`,
      [account.id, account.cutoff],
    )
    if (!remaining[0]?.more) {
      await query(
        provider === 'facebook'
          ? `/* completeUnlinkedFriendEdgeCleanup */ UPDATE facebook_accounts
         SET friend_edges_cleanup_completed_at = friend_edges_invalidated_at WHERE id = $1::uuid`
          : provider === 'github'
            ? `/* completeUnlinkedFriendEdgeCleanup */ UPDATE github_accounts
         SET friend_edges_cleanup_completed_at = friend_edges_invalidated_at WHERE id = $1::uuid`
            : `/* completeUnlinkedFriendEdgeCleanup */ UPDATE x_accounts
         SET friend_edges_cleanup_completed_at = friend_edges_invalidated_at WHERE id = $1::uuid`,
        [account.id],
      )
    }
    await query.commit()
    return {
      deleted: outgoingDeleted + (incoming?.rowCount ?? 0),
      resolved: 0,
      worked: true,
      hasMore: remaining[0]?.more ?? false,
    }
  }

  const { rows } = await query<{ id: string }>(
    `/* lockFriendReferenceResolution */
     /* deadlock-safe: the non-key target marker lock is compatible with importer FK KEY SHARE. */
     SELECT id
     FROM ${accountTable}
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
       ${accountFilter}
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`,
    accountParameters,
  )
  const account = rows[0]
  if (!account) return { deleted: 0, resolved: 0, worked: false, hasMore: false }
  const page = await resolveFriendReferencePage(query, provider, account.id, batchSize)
  if (!page.hasMore) {
    await query(
      provider === 'facebook'
        ? `/* completeFriendReferenceResolution */ UPDATE facebook_accounts
       SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`
        : provider === 'github'
          ? `/* completeFriendReferenceResolution */ UPDATE github_accounts
       SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`
          : `/* completeFriendReferenceResolution */ UPDATE x_accounts
       SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`,
      [account.id],
    )
  }
  await query.commit()
  return { deleted: 0, resolved: page.resolved, worked: true, hasMore: page.hasMore }
}

async function hasPendingOAuthFriendEdgeWork(
  now: Date,
  scope: Parameters<typeof cleanupOAuthFriendEdgeWork>[2] = {},
): Promise<boolean> {
  const accountFilter = scope.accountId ? ' AND id = $2::uuid' : ''
  const eraseFilter = scope.phase === 'resolve' ? ' AND FALSE' : ''
  const resolveFilter = scope.phase === 'erase' ? ' AND FALSE' : ''
  const selectedProviders = providers.filter(
    provider => !scope.provider || provider === scope.provider,
  )
  const pendingFor = (provider: FriendProvider) => `
    EXISTS (SELECT 1 FROM ${provider}_accounts
            WHERE friend_edges_invalidated_at < $1::timestamptz${eraseFilter}${accountFilter}
              AND friend_edges_cleanup_completed_at IS DISTINCT FROM friend_edges_invalidated_at)
    OR EXISTS (SELECT 1 FROM ${provider}_accounts
               WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz${resolveFilter}${accountFilter})`
  const { rows } = await read<{ pending: boolean }>(
    `/* hasPendingOAuthFriendEdgeWork */ SELECT (${selectedProviders.map(pendingFor).join(' OR ')}) AS pending`,
    scope.accountId ? [now, scope.accountId] : [now],
  )
  return rows[0]?.pending ?? false
}
