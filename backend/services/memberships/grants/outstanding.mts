import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { membershipAdditionalWorkMaxValues } from '../work-limits.mts'

/**
 * Reads up to the hard ceiling so lowering the configured cap never hides existing grants.
 *
 * Uses a correlated primary-key scalar subquery so PostgreSQL probes `membership_source_states_pkey`
 * per user grant instead of hashing a sequential scan of `membership_source_states` in custom plans;
 * a missing source-state row yields NULL and is excluded by `WHERE`.
 */
export async function getOutstandingMembershipGrantIds(
  userId: string,
  query: QueryExecutor,
): Promise<string[]> {
  // Include user_id in ORDER BY so generic plans match idx_membership_grants__user_id.
  const { rows } = await query<{ id: string }>(sql`/* getOutstandingMembershipGrantIds */
    SELECT grant_row.id
    FROM membership_grants grant_row
    WHERE grant_row.user_id = ${userId}
      AND grant_row.revoked_at IS NULL
      AND (
        SELECT source_state.expired_at IS NULL
        FROM membership_source_states source_state
        WHERE source_state.membership_source_id = grant_row.membership_source_id
      )
    ORDER BY grant_row.user_id, grant_row.id
    LIMIT ${membershipAdditionalWorkMaxValues.outstanding_grants_per_user}`)
  return rows.map(row => row.id)
}
