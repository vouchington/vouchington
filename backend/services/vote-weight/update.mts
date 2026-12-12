import { write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { gatherVoteWeightFactors } from './gather-factors.mts'
import { calculateVoteWeight } from './calculate.mts'

/**
 * Recomputes `vote_weight_calculated`, which stays current while an override is set. `weight` and
 * `changed` describe the effective `vote_weight` (override, or calculated times the external
 * multiplier), so a recalculation under an override reports no change.
 */
export async function recalculateUserVoteWeight(
  userId: string,
  opts?: { readFromWriter?: true; query?: QueryExecutor },
): Promise<{ weight: number; changed: boolean }> {
  const query = opts?.query ?? write
  const { rows: versions } = await query<{
    version: string
  }>(sql`/* recalculateUserVoteWeight:version */
    SELECT xmin::text AS version FROM users
    WHERE id = ${userId} AND deleted_at IS NULL`)
  const version = versions[0]?.version
  if (!version) return { weight: 1, changed: false }

  // The version and factors use the writer. Holding a transaction across the gather can
  // exhaust the pool because factor gathering borrows another writer connection.
  const factors = await gatherVoteWeightFactors(userId, {
    readFromWriter: opts?.readFromWriter ?? true,
  })
  if (!factors) return { weight: 1, changed: false }

  const calculated = calculateVoteWeight(factors)
  const { rows } = await query<{ vote_weight: number; applied: boolean }>(
    sql`/* recalculateUserVoteWeight:apply */
      UPDATE users
      SET vote_weight_calculated = CASE WHEN users.xmin::text = ${version}
            THEN ${calculated} ELSE vote_weight_calculated END,
          vote_weight_recalculated_at = CASE WHEN users.xmin::text = ${version}
            THEN CURRENT_TIMESTAMP ELSE NULL END
      WHERE id = ${userId}
        AND deleted_at IS NULL
      RETURNING vote_weight, vote_weight_recalculated_at IS NOT NULL AS applied
    `,
  )
  const row = rows[0]
  if (!row) return { weight: factors.current_weight, changed: false }
  if (!row.applied) throw new Error('Vote-weight recalculation raced with a newer user change')
  return { weight: row.vote_weight, changed: row.vote_weight !== factors.current_weight }
}
