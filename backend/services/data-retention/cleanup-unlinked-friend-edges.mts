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
    `/* eraseUnlinkedOutgoingFriendEdges */ WITH candidates AS (
         SELECT id FROM ${provider}_friends
         WHERE ${provider}_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
         ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
       ) DELETE FROM ${provider}_friends target USING candidates WHERE target.id = candidates.id
         AND target.${provider}_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`,
    [account.id, account.cutoff, batchSize],
  )
  const outgoingDeleted = outgoing.rowCount ?? 0
  const incoming =
    outgoingDeleted < batchSize
      ? await query(
          `/* eraseUnlinkedIncomingFriendEdges */ WITH candidates AS (
               SELECT id FROM ${provider}_friends
               WHERE friend_${provider}_account_id = $1::uuid AND last_observed_at <= $2::timestamptz
               -- lock-reason: prevents: waiting on incoming edges under the account lock; writer: friend import taking account FK locks.
               ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
             ) DELETE FROM ${provider}_friends target USING candidates WHERE target.id = candidates.id
               AND target.friend_${provider}_account_id = $1::uuid AND target.last_observed_at <= $2::timestamptz`,
          [account.id, account.cutoff, batchSize - outgoingDeleted],
        )
      : null
  const { rows: remaining } = await query<{ more: boolean }>(
    `/* hasUnlinkedFriendEdges */ SELECT
         EXISTS (SELECT 1 FROM ${provider}_friends WHERE ${provider}_account_id = $1::uuid
                 AND last_observed_at <= $2::timestamptz)
         OR EXISTS (SELECT 1 FROM ${provider}_friends WHERE friend_${provider}_account_id = $1::uuid
                    AND last_observed_at <= $2::timestamptz) AS more`,
    [account.id, account.cutoff],
  )
  if (!remaining[0]?.more) {
    await query(
      `/* completeUnlinkedFriendEdgeCleanup */ UPDATE ${provider}_accounts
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
