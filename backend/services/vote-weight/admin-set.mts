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
  const changed = await runWithTransaction(undefined, async (query: TransactionQuery) => {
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
    return after.vote_weight !== before.vote_weight
  })
  // The effective weight changed with the override, so the user's elections are recomputed.
  if (changed) await enqueueBulkElectionUpdateReplay([userId])
}

export async function adminClearVoteWeight(currentUserId: string, userId: string): Promise<void> {
  assert(isUUID(userId), 422, 'Invalid user ID')
  const { changed, hadOverride } = await runWithTransaction(
    undefined,
    async (query: TransactionQuery) => {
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
      return {
        changed: after.vote_weight !== before.vote_weight,
        hadOverride: before.vote_weight_override !== null,
      }
    },
  )
  // The calculated weight takes effect at once, so the elections replay when it differs. A
  // recalculation also refreshes a calculation that went stale under the override, such as
  // after an OAuth disconnect, which marks nothing dirty; it replays again if the weight moves. The
  // clear also marks the calculation dirty, so the dirty-marker dispatcher recovers a failed enqueue.
  if (changed) await enqueueBulkElectionUpdateReplay([userId])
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
