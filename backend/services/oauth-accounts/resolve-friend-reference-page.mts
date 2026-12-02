import type { TransactionQuery } from '@data-stores/psql'
import { getOAuthFriendReferenceConnectBatchSize } from './work-limits.mts'

type FriendProvider = 'facebook' | 'github' | 'x'

/** Resolve one indexed page; callers hold the target account row lock. */
export async function resolveFriendReferencePage(
  query: TransactionQuery,
  provider: FriendProvider,
  accountId: string,
  batchSize: number,
): Promise<{ resolved: number; hasMore: boolean }> {
  if (provider === 'facebook') {
    const updated = await query(
      `/* resolveFriendReferencePage */ WITH candidates AS (
         SELECT eligible.id FROM facebook_accounts account
         CROSS JOIN LATERAL (
           SELECT edge.id FROM facebook_friends edge
           WHERE edge.facebook_friend_id = account.facebook_user_id AND edge.friend_facebook_account_id IS NULL
             AND (edge.facebook_friend_id, edge.last_observed_at) >
               (account.facebook_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
           ORDER BY edge.last_observed_at, edge.id
           LIMIT $2::integer
         ) eligible
         WHERE account.id = $1::uuid
       ) UPDATE facebook_friends target SET friend_facebook_account_id = $1::uuid
         FROM candidates WHERE target.id = candidates.id AND target.friend_facebook_account_id IS NULL`,
      [accountId, batchSize],
    )
    const { rows: remaining } = await query(
      `/* hasUnresolvedFriendReferences */ SELECT eligible.id FROM facebook_accounts account
       CROSS JOIN LATERAL (
         SELECT edge.id FROM facebook_friends edge
         WHERE edge.facebook_friend_id = account.facebook_user_id AND edge.friend_facebook_account_id IS NULL
           AND (edge.facebook_friend_id, edge.last_observed_at) >
             (account.facebook_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
         ORDER BY edge.last_observed_at, edge.id LIMIT 1
       ) eligible
       WHERE account.id = $1::uuid`,
      [accountId],
    )
    return { resolved: updated.rowCount ?? 0, hasMore: remaining.length > 0 }
  }
  if (provider === 'github') {
    const updated = await query(
      `/* resolveFriendReferencePage */ WITH candidates AS (
         SELECT eligible.id FROM github_accounts account
         CROSS JOIN LATERAL (
           SELECT edge.id FROM github_friends edge
           WHERE edge.github_friend_id = account.github_user_id AND edge.friend_github_account_id IS NULL
             AND (edge.github_friend_id, edge.last_observed_at) >
               (account.github_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
           ORDER BY edge.last_observed_at, edge.id
           LIMIT $2::integer
         ) eligible
         WHERE account.id = $1::uuid
       ) UPDATE github_friends target SET friend_github_account_id = $1::uuid
         FROM candidates WHERE target.id = candidates.id AND target.friend_github_account_id IS NULL`,
      [accountId, batchSize],
    )
    const { rows: remaining } = await query(
      `/* hasUnresolvedFriendReferences */ SELECT eligible.id FROM github_accounts account
       CROSS JOIN LATERAL (
         SELECT edge.id FROM github_friends edge
         WHERE edge.github_friend_id = account.github_user_id AND edge.friend_github_account_id IS NULL
           AND (edge.github_friend_id, edge.last_observed_at) >
             (account.github_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
         ORDER BY edge.last_observed_at, edge.id LIMIT 1
       ) eligible
       WHERE account.id = $1::uuid`,
      [accountId],
    )
    return { resolved: updated.rowCount ?? 0, hasMore: remaining.length > 0 }
  }
  const updated = await query(
    `/* resolveFriendReferencePage */ WITH candidates AS (
       SELECT eligible.id FROM x_accounts account
       CROSS JOIN LATERAL (
         SELECT edge.id FROM x_friends edge
         WHERE edge.x_friend_id = account.x_user_id AND edge.friend_x_account_id IS NULL
           AND (edge.x_friend_id, edge.last_observed_at) >
             (account.x_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
         ORDER BY edge.last_observed_at, edge.id
         LIMIT $2::integer
       ) eligible
       WHERE account.id = $1::uuid
     ) UPDATE x_friends target SET friend_x_account_id = $1::uuid
       FROM candidates WHERE target.id = candidates.id AND target.friend_x_account_id IS NULL`,
    [accountId, batchSize],
  )
  const { rows: remaining } = await query(
    `/* hasUnresolvedFriendReferences */ SELECT eligible.id FROM x_accounts account
     CROSS JOIN LATERAL (
       SELECT edge.id FROM x_friends edge
       WHERE edge.x_friend_id = account.x_user_id AND edge.friend_x_account_id IS NULL
         AND (edge.x_friend_id, edge.last_observed_at) >
           (account.x_user_id, COALESCE(account.friend_edges_invalidated_at, '-infinity'::timestamptz))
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
  provider: FriendProvider,
  accountId: string,
): Promise<void> {
  const page = await resolveFriendReferencePage(
    query,
    provider,
    accountId,
    getOAuthFriendReferenceConnectBatchSize(),
  )
  if (page.hasMore) return
  if (provider === 'facebook') {
    await query(
      `/* completeConnectedFriendResolution */ UPDATE facebook_accounts
       SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`,
      [accountId],
    )
    return
  }
  if (provider === 'github') {
    await query(
      `/* completeConnectedFriendResolution */ UPDATE github_accounts
       SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`,
      [accountId],
    )
    return
  }
  await query(
    `/* completeConnectedFriendResolution */ UPDATE x_accounts
     SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`,
    [accountId],
  )
}
