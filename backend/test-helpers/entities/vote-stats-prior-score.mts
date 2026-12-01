/**
 * Queries for the concurrent vote-stats prior-score test: two open transactions, one writer
 * queued behind the other.
 */

import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function getTransactionBackendPid(query: TransactionQuery): Promise<number> {
  const { rows } = await query<{ pid: number }>(sql`/* getTransactionBackendPid */
    SELECT pg_backend_pid() AS pid`)
  return rows[0]!.pid
}

/**
 * Resolves once the backend is queued on a lock, or rejects at the deadline. Each poll runs on a
 * pooled connection outside the open transactions: pg_stat_activity is snapshotted per
 * transaction, so polling from inside one would keep returning the first read.
 */
export async function waitForBackendOnLock(pid: number): Promise<void> {
  const deadline = performance.now() + 2_000
  while (performance.now() < deadline) {
    const { rows } = await write<{ waiting: boolean }>(sql`/* isBackendWaitingOnLock */
      SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity WHERE pid = ${pid} AND wait_event_type = 'Lock'
      ) AS waiting`)
    if (rows[0]!.waiting) return
  }
  throw new Error(`Backend ${pid} did not queue on a lock`)
}

export async function getTopicVotesScoreNet(
  query: TransactionQuery,
  topicId: string,
): Promise<number> {
  const { rows } = await query<{ votes_score_net: number }>(sql`/* getTopicVotesScoreNet */
    SELECT votes_score_net FROM topics WHERE id = ${topicId}`)
  return rows[0]!.votes_score_net
}
