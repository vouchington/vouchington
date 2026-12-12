import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import { recordModeratorAction } from '@services/moderator-actions'
import {
  enqueueBulkElectionUpdateReplay,
  enqueueRecalculateUserVoteWeight,
} from '@queues/vote-aggregation/enqueues/vote-weight'
import sql from 'sql-template-strings'

type VoteWeightState = { vote_weight: number; vote_weight_override: number | null }

export async function adminSetVoteWeight(
  currentUserId: string,
  userId: string,
  weight: number,
): Promise<void> {
  assert(
    typeof weight === 'number' && Number.isFinite(weight) && weight >= 0 && weight <= 1_000_000,
    400,
    'Invalid weight value',
  )
  assert(isUUID(userId), 422, 'Invalid user ID')
  await runWithTransaction(undefined, async (query: TransactionQuery) => {
    const before = await readVoteWeightState(query, userId)
    const { rows } = await query<VoteWeightState>(sql`/* adminSetVoteWeight */
    UPDATE users SET vote_weight_override = ${weight}
    WHERE id = ${userId}
    RETURNING vote_weight, vote_weight_override
  `)
    const after = rows[0]!
    await recordModeratorAction(
      currentUserId,
      { actionType: 'vote_weight_set', targetUserId: userId, metadata: { before, after } },
      { query },
    )
  })
  // Always replay: the before-state read is unlocked, so a comparison could miss a concurrent
  // change. This is a single-user staff action, so an extra replay costs nothing.
  await enqueueBulkElectionUpdateReplay([userId])
}

export async function adminClearVoteWeight(currentUserId: string, userId: string): Promise<void> {
  assert(isUUID(userId), 422, 'Invalid user ID')
  const hadOverride = await runWithTransaction(undefined, async (query: TransactionQuery) => {
    const before = await readVoteWeightState(query, userId)
    const { rows } = await query<VoteWeightState>(sql`/* adminClearVoteWeight */
    UPDATE users SET vote_weight_override = NULL,
      vote_weight_recalculated_at = CASE WHEN vote_weight_override IS NOT NULL
        THEN NULL ELSE vote_weight_recalculated_at END
    WHERE id = ${userId}
    RETURNING vote_weight, vote_weight_override
  `)
    const after = rows[0]!
    await recordModeratorAction(
      currentUserId,
      { actionType: 'vote_weight_reset', targetUserId: userId, metadata: { before, after } },
      { query },
    )
    return before.vote_weight_override !== null
  })
  // Always replay (see adminSetVoteWeight). A recalculation also refreshes a calculation that went
  // stale under the override, such as after an OAuth disconnect, which marks nothing dirty; it
  // replays again if the weight moves. The clear also marks the calculation dirty, so the
  // dirty-marker dispatcher recovers a failed enqueue.
  await enqueueBulkElectionUpdateReplay([userId])
  if (hadOverride) await enqueueRecalculateUserVoteWeight(userId)
}

async function readVoteWeightState(
  query: TransactionQuery,
  userId: string,
): Promise<VoteWeightState> {
  const { rows } = await query<VoteWeightState>(sql`/* adminVoteWeightPreviousState */
    SELECT vote_weight, vote_weight_override FROM users
    WHERE id = ${userId} AND deleted_at IS NULL
  `)
  assert(rows[0], 404, 'User not found')
  return rows[0]
}
