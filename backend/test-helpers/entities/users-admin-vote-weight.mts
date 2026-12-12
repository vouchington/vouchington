import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

// vote_weight_override makes the effective weight stay at this value through recalculation.
// This stays out of @services/vote-weight: that package already depends on elections-votes.
export async function setTestUserAdminVoteWeight(
  userId: string,
  voteWeight: number,
): Promise<void> {
  await write(sql`/* setTestUserAdminVoteWeight */
    UPDATE users
    SET vote_weight_override = ${voteWeight}
    WHERE id = ${userId}
  `)
}

export async function readTestUserVoteWeightColumns(userId: string): Promise<{
  vote_weight: number
  vote_weight_calculated: number
  vote_weight_override: number | null
  vote_weight_external_multiplier: number | null
}> {
  const { rows } = await read<{
    vote_weight: number
    vote_weight_calculated: number
    vote_weight_override: number | null
    vote_weight_external_multiplier: number | null
  }>(sql`/* readTestUserVoteWeightColumns */
    SELECT vote_weight, vote_weight_calculated, vote_weight_override, vote_weight_external_multiplier
    FROM users WHERE id = ${userId}
  `)
  return rows[0]!
}

export async function setTestUserExternalVoteWeightMultiplier(
  userId: string,
  multiplier: number | null,
): Promise<void> {
  await write(sql`/* setTestUserExternalVoteWeightMultiplier */
    UPDATE users SET vote_weight_external_multiplier = ${multiplier} WHERE id = ${userId}
  `)
}
