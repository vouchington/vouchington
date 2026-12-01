/**
 * Queries for the concurrent vote-stats prior-score test: two open transactions, one writer
 * queued behind the other.
 */

import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function getTransactionBackendPid(query: TransactionQuery): Promise<number> {
  const { rows } = await query<{ pid: number }>(sql`/* getTransactionBackendPid */
    SELECT pg_backend_pid() AS pid`)
  return rows[0]!.pid
}

export async function isBackendWaitingOnLock(
  query: TransactionQuery,
  pid: number,
): Promise<boolean> {
  const { rows } = await query<{ waiting: boolean }>(sql`/* isBackendWaitingOnLock */
    SELECT EXISTS (
      SELECT 1 FROM pg_stat_activity WHERE pid = ${pid} AND wait_event_type = 'Lock'
    ) AS waiting`)
  return rows[0]!.waiting
}

export async function getTopicVotesScoreNet(
  query: TransactionQuery,
  topicId: string,
): Promise<number> {
  const { rows } = await query<{ votes_score_net: number }>(sql`/* getTopicVotesScoreNet */
    SELECT votes_score_net FROM topics WHERE id = ${topicId}`)
  return rows[0]!.votes_score_net
}
