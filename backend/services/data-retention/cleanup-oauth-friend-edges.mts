import {
  eraseUnlinkedFriendEdges,
  providers,
  type FriendProvider,
} from './cleanup-unlinked-friend-edges.mts'
import { beginTransaction, read } from '@data-stores/psql'
import type { DataRetentionLimits } from './config.mts'
import { resolveFriendReferencePage } from '@services/oauth-accounts/resolve-friend-reference-page'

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
  const accountFilter = accountId ? 'AND id = $2::uuid' : ''
  const accountParameters = accountId ? [now, accountId] : [now]
  await using query = await beginTransaction()
  if (phase === 'erase') {
    const { rows } = await query<{ id: string; cutoff: string }>(
      provider === 'facebook'
        ? `/* lockUnlinkedFriendEdgeAccount */
       SELECT id, friend_edges_invalidated_at::text AS cutoff
       FROM facebook_accounts
       WHERE friend_edges_invalidated_at IS NOT NULL
         AND friend_edges_invalidated_at < $1::timestamptz
         AND friend_edges_cleanup_completed_at IS DISTINCT FROM friend_edges_invalidated_at
         ${accountFilter}
       -- lock-reason: prevents: retaining or erasing edges from the wrong linkage generation; writer: OAuth provider unlink and relink.
       ORDER BY friend_edges_invalidated_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`
        : provider === 'github'
          ? `/* lockUnlinkedFriendEdgeAccount */
       SELECT id, friend_edges_invalidated_at::text AS cutoff
       FROM github_accounts
       WHERE friend_edges_invalidated_at IS NOT NULL
         AND friend_edges_invalidated_at < $1::timestamptz
         AND friend_edges_cleanup_completed_at IS DISTINCT FROM friend_edges_invalidated_at
         ${accountFilter}
       -- lock-reason: prevents: retaining or erasing edges from the wrong linkage generation; writer: OAuth provider unlink and relink.
       ORDER BY friend_edges_invalidated_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`
          : `/* lockUnlinkedFriendEdgeAccount */
       SELECT id, friend_edges_invalidated_at::text AS cutoff
       FROM x_accounts
       WHERE friend_edges_invalidated_at IS NOT NULL
         AND friend_edges_invalidated_at < $1::timestamptz
         AND friend_edges_cleanup_completed_at IS DISTINCT FROM friend_edges_invalidated_at
         ${accountFilter}
       -- lock-reason: prevents: retaining or erasing edges from the wrong linkage generation; writer: OAuth provider unlink and relink.
       ORDER BY friend_edges_invalidated_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      accountParameters,
    )
    const account = rows[0]
    if (!account) return { deleted: 0, resolved: 0, worked: false, hasMore: false }
    const result = await eraseUnlinkedFriendEdges(query, provider, account, batchSize)
    await query.commit()
    return result
  }

  // lock-reason: prevents: resolving stale linkage markers during relink; writer: OAuth account linking.
  const { rows } = await query<{ id: string }>(
    provider === 'facebook'
      ? accountId
        ? `/* lockFriendReferenceResolution */
     SELECT id
     FROM facebook_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
       AND id = $2::uuid
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`
        : `/* lockFriendReferenceResolution */
     SELECT id
     FROM facebook_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`
      : provider === 'github'
        ? accountId
          ? `/* lockFriendReferenceResolution */
     SELECT id
     FROM github_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
       AND id = $2::uuid
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`
          : `/* lockFriendReferenceResolution */
     SELECT id
     FROM github_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`
        : accountId
          ? `/* lockFriendReferenceResolution */
     SELECT id
     FROM x_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
       AND id = $2::uuid
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`
          : `/* lockFriendReferenceResolution */
     SELECT id
     FROM x_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz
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
  // A scoped sweep probes one provider, a global sweep all three in one read.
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
