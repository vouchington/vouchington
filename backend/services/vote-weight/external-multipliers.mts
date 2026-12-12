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
 * each user whose effective weight changed (a user under an override keeps its weight). A null
 * multiplier clears the user's value; unknown and deleted users are skipped. Returns the ids
 * whose effective weight changed.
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
  // The previous weight comes from the statement snapshot, so a concurrent override change can
  // only add or drop a harmless replay; the replay reads the current weight when it runs.
  const { rows } = await write<{ id: string }>(sql`/* setVoteWeightExternalMultipliers */
    WITH input AS (
      SELECT user_id, multiplier
      FROM unnest(${entries.map(e => e.userId)}::uuid[], ${entries.map(e => e.multiplier)}::double precision[])
        AS input(user_id, multiplier)
    ), target AS (
      SELECT u.id, u.vote_weight AS previous_weight
      FROM users u
      JOIN input ON input.user_id = u.id
      WHERE u.deleted_at IS NULL
        AND u.vote_weight_external_multiplier IS DISTINCT FROM input.multiplier
    ), updated AS (
      UPDATE users u
      SET vote_weight_external_multiplier = input.multiplier
      FROM input, target
      WHERE input.user_id = u.id AND target.id = u.id
      RETURNING u.id, u.vote_weight
    )
    SELECT updated.id
    FROM updated
    JOIN target ON target.id = updated.id
    WHERE updated.vote_weight IS DISTINCT FROM target.previous_weight
  `)
  const changedIds = rows.map(row => row.id)
  if (changedIds.length > 0) await enqueueBulkElectionUpdateReplay(changedIds)
  return changedIds
}
