import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { write } from '@data-stores/psql'
import { enqueueBulkElectionUpdateReplay } from '@queues/vote-aggregation/enqueues/vote-weight'
import sql from 'sql-template-strings'

export const MAX_EXTERNAL_MULTIPLIERS_PER_REQUEST = 500
export const MAX_EXTERNAL_MULTIPLIER = 10

export type ExternalMultiplierInput = { userId: string; multiplier: number | null }

/**
 * Stores the external pipeline's multipliers in one statement and queues the election recompute of
 * each listed user who has no override (an override keeps its weight), changed or not, so a retry
 * repairs a failed enqueue. A null multiplier clears the user's value; unknown and deleted users
 * are skipped. Returns the ids queued for replay.
 */
export async function setVoteWeightExternalMultipliers(
  rawEntries: readonly ExternalMultiplierInput[],
): Promise<string[]> {
  let entries = rawEntries
  assert(entries.length > 0, 422, 'At least one multiplier is required')
  // UUIDs are case-insensitive in Postgres, so duplicates are judged on the canonical form.
  entries = entries.map(entry => ({ ...entry, userId: entry.userId.toLowerCase() }))
  assert(
    entries.length <= MAX_EXTERNAL_MULTIPLIERS_PER_REQUEST,
    422,
    `At most ${MAX_EXTERNAL_MULTIPLIERS_PER_REQUEST} multipliers per request`,
  )
  assert(
    new Set(entries.map(entry => entry.userId)).size === entries.length,
    422,
    'Each user may appear once per request',
  )
  for (const { userId, multiplier } of entries) {
    assert(isUUID(userId), 422, 'Invalid user ID')
    assert(
      multiplier === null ||
        (typeof multiplier === 'number' &&
          Number.isFinite(multiplier) &&
          multiplier >= 0 &&
          multiplier <= MAX_EXTERNAL_MULTIPLIER),
      422,
      'Invalid multiplier',
    )
  }
  // Every listed user that exists, is not deleted and has no override is replayed, whether or not
  // the column changed: the write commits before the enqueue, so a retry after a failed enqueue
  // must still replay. Comparing weights would use the statement snapshot, which a concurrent
  // commit can invalidate. An extra replay is harmless (it reads the current weight when it runs,
  // and its job id is per user) and the batch is capped.
  const { rows } = await write<{ id: string }>(sql`/* setVoteWeightExternalMultipliers */
    WITH input AS (
      SELECT user_id, multiplier
      FROM unnest(${entries.map(e => e.userId)}::uuid[], ${entries.map(e => e.multiplier)}::double precision[])
        AS input(user_id, multiplier)
    ), updated AS (
      UPDATE users u
      SET vote_weight_external_multiplier = input.multiplier
      FROM input
      WHERE input.user_id = u.id
        AND u.deleted_at IS NULL
        AND u.vote_weight_external_multiplier IS DISTINCT FROM input.multiplier
      RETURNING u.id
    )
    SELECT u.id -- the UPDATE CTE runs to completion even though nothing reads it
    FROM users u
    JOIN input ON input.user_id = u.id
    WHERE u.deleted_at IS NULL AND u.vote_weight_override IS NULL
  `)
  const replayIds = rows.map(row => row.id)
  if (replayIds.length > 0) await enqueueBulkElectionUpdateReplay(replayIds)
  return replayIds
}
