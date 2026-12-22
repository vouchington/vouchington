import { write } from '@data-stores/psql'
import { assertFriendSyncProvider, type FriendSyncProvider } from '@voucha/config/friend-sync'

export async function invalidateTestFriendEdges(provider: FriendSyncProvider, id: string) {
  assertFriendSyncProvider(provider)
  const { rows } = await write<{ cutoff: string }>(
    `/* invalidateTestFriendEdges */ UPDATE ${provider}_accounts
     SET friend_edges_invalidated_at = $2::timestamptz, friend_edges_cleanup_completed_at = NULL
     WHERE id = $1::uuid RETURNING friend_edges_invalidated_at::text AS cutoff`,
    [id, '2020-01-01 00:00:00.123900+00'],
  )
  return rows[0]!.cutoff
}

export function expectedFriendEdgeLock(provider: FriendSyncProvider, accountId?: string) {
  return `/* lockUnlinkedFriendEdgeAccount */
       SELECT id, friend_edges_invalidated_at::text AS cutoff
       FROM ${provider}_accounts
       WHERE friend_edges_invalidated_at IS NOT NULL
         AND friend_edges_invalidated_at < $1::timestamptz
         AND friend_edges_cleanup_completed_at IS DISTINCT FROM friend_edges_invalidated_at
         ${accountId ? 'AND id = $2::uuid' : ''}
       -- lock-reason: prevents: retaining or erasing edges from the wrong linkage generation; writer: OAuth provider unlink and relink.
       ORDER BY friend_edges_invalidated_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`
}

export function expectedFriendEdgeErase(
  provider: FriendSyncProvider,
  id: string,
  cutoff: string,
  batchSize: number,
) {
  const account = `${provider}_account_id`
  const edges = `${provider}_friends`
  return [
    {
      text: `/* eraseUnlinkedOutgoingFriendEdges */ WITH candidates AS (
         SELECT id FROM ${edges}
         WHERE ${account} = $1::uuid AND last_observed_at <= $2::timestamptz
         ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
       ) DELETE FROM ${edges} target USING candidates WHERE target.id = candidates.id
         AND target.${account} = $1::uuid AND target.last_observed_at <= $2::timestamptz`,
      values: [id, cutoff, batchSize],
    },
    {
      text: `/* eraseUnlinkedIncomingFriendEdges */ WITH candidates AS (
               SELECT id FROM ${edges}
               WHERE friend_${account} = $1::uuid AND last_observed_at <= $2::timestamptz
               -- lock-reason: prevents: waiting on incoming edges under the account lock; writer: friend import taking account FK locks.
               ORDER BY last_observed_at, id LIMIT $3::integer FOR UPDATE SKIP LOCKED
             ) DELETE FROM ${edges} target USING candidates WHERE target.id = candidates.id
               AND target.friend_${account} = $1::uuid AND target.last_observed_at <= $2::timestamptz`,
      values: [id, cutoff, batchSize],
    },
    {
      text: `/* hasUnlinkedFriendEdges */ SELECT
         EXISTS (SELECT 1 FROM ${edges} WHERE ${account} = $1::uuid
                 AND last_observed_at <= $2::timestamptz)
         OR EXISTS (SELECT 1 FROM ${edges} WHERE friend_${account} = $1::uuid
                    AND last_observed_at <= $2::timestamptz) AS more`,
      values: [id, cutoff],
    },
    {
      text: `/* completeUnlinkedFriendEdgeCleanup */ UPDATE ${provider}_accounts
         SET friend_edges_cleanup_completed_at = friend_edges_invalidated_at WHERE id = $1::uuid`,
      values: [id],
    },
  ]
}
