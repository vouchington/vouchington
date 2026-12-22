import type { TransactionQuery } from '@data-stores/psql'
export const providers = ['facebook', 'github', 'x'] as const
export type FriendProvider = (typeof providers)[number]

export async function eraseUnlinkedFriendEdges(
  query: TransactionQuery,
  provider: FriendProvider,
  account: { id: string; cutoff: string },
  batchSize: number,
) {
  // lock-reason: prevents: waiting on outgoing edges under the account lock; writer: friend import taking account FK locks.
  const outgoing = await query(
    provider === 'facebook'
      ? `/* eraseUnlinkedOutgoingFriendEdges */ WITH candidates AS (
         SELECT id FROM facebook_friends
         WHERE facebook_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
         ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
       ) DELETE FROM facebook_friends target USING candidates WHERE target.id = candidates.id
         AND target.facebook_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`
      : provider === 'github'
        ? `/* eraseUnlinkedOutgoingFriendEdges */ WITH candidates AS (
         SELECT id FROM github_friends
         WHERE github_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
         ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
       ) DELETE FROM github_friends target USING candidates WHERE target.id = candidates.id
         AND target.github_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`
        : `/* eraseUnlinkedOutgoingFriendEdges */ WITH candidates AS (
         SELECT id FROM x_friends
         WHERE x_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
         ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
       ) DELETE FROM x_friends target USING candidates WHERE target.id = candidates.id
         AND target.x_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`,
    [account.id, account.cutoff, batchSize],
  )
  const outgoingDeleted = outgoing.rowCount ?? 0
  const incoming =
    outgoingDeleted < batchSize
      ? await query(
          provider === 'facebook'
            ? `/* eraseUnlinkedIncomingFriendEdges */ WITH candidates AS (
               SELECT id FROM facebook_friends
               WHERE friend_facebook_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
               -- lock-reason: prevents: waiting on incoming edges under the account lock; writer: friend import taking account FK locks.
               ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
             ) DELETE FROM facebook_friends target USING candidates WHERE target.id = candidates.id
               AND target.friend_facebook_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`
            : provider === 'github'
              ? `/* eraseUnlinkedIncomingFriendEdges */ WITH candidates AS (
               SELECT id FROM github_friends
               WHERE friend_github_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
               -- lock-reason: prevents: waiting on incoming edges under the account lock; writer: friend import taking account FK locks.
               ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
             ) DELETE FROM github_friends target USING candidates WHERE target.id = candidates.id
               AND target.friend_github_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`
              : `/* eraseUnlinkedIncomingFriendEdges */ WITH candidates AS (
               SELECT id FROM x_friends
               WHERE friend_x_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
               -- lock-reason: prevents: waiting on incoming edges under the account lock; writer: friend import taking account FK locks.
               ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
             ) DELETE FROM x_friends target USING candidates WHERE target.id = candidates.id
               AND target.friend_x_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`,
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
  return {
    deleted: outgoingDeleted + (incoming?.rowCount ?? 0),
    resolved: 0,
    worked: true,
    hasMore: remaining[0]?.more ?? false,
  }
}
