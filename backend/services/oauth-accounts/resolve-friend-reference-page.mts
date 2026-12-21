import type { TransactionQuery } from '@data-stores/psql'
import { getOAuthFriendReferenceConnectBatchSize } from './work-limits.mts'
import { assertFriendSyncProvider, type FriendSyncProvider } from '@voucha/config/friend-sync'

/** Resolve one indexed page; callers hold the target account row lock. */
export async function resolveFriendReferencePage(
  query: TransactionQuery,
  provider: FriendSyncProvider,
  accountId: string,
  batchSize: number,
): Promise<{ resolved: number; hasMore: boolean }> {
  assertFriendSyncProvider(provider)
  const updated = await query(
    `/* resolveFriendReferencePage */ WITH candidates AS (
       SELECT eligible.id FROM ${provider}_accounts account
       CROSS JOIN LATERAL (
         SELECT edge.id FROM ${provider}_friends edge
         WHERE edge.${provider}_friend_id = account.${provider}_user_id AND edge.friend_${provider}_account_id IS NULL
           AND (edge.${provider}_friend_id, edge.last_observed_at) >
             (account.${provider}_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
         ORDER BY edge.last_observed_at, edge.id
         LIMIT $2::integer
       ) eligible
       WHERE account.id = $1::uuid
     ) UPDATE ${provider}_friends target SET friend_${provider}_account_id = $1::uuid
       FROM candidates WHERE target.id = candidates.id AND target.friend_${provider}_account_id IS NULL`,
    [accountId, batchSize],
  )
  const { rows: remaining } = await query(
    `/* hasUnresolvedFriendReferences */ SELECT eligible.id FROM ${provider}_accounts account
     CROSS JOIN LATERAL (
       SELECT edge.id FROM ${provider}_friends edge
       WHERE edge.${provider}_friend_id = account.${provider}_user_id AND edge.friend_${provider}_account_id IS NULL
         AND (edge.${provider}_friend_id, edge.last_observed_at) >
           (account.${provider}_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
       ORDER BY edge.last_observed_at, edge.id LIMIT 1
     ) eligible
     WHERE account.id = $1::uuid`,
    [accountId],
  )
  return { resolved: updated.rowCount ?? 0, hasMore: remaining.length > 0 }
}

/** Resolve one connect-time page and clear the pending marker once drained. */
export async function resolveConnectedFriendReferences(
  query: TransactionQuery,
  provider: FriendSyncProvider,
  accountId: string,
): Promise<void> {
  const page = await resolveFriendReferencePage(
    query,
    provider,
    accountId,
    getOAuthFriendReferenceConnectBatchSize(),
  )
  if (page.hasMore) return
  await query(
    `/* completeConnectedFriendResolution */ UPDATE ${provider}_accounts
     SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`,
    [accountId],
  )
}
