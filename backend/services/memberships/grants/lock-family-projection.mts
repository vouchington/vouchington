import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

// lock-reason: prevents: family fallback selecting a covered grant while it is being revoked; writer: revokeMembershipGrant and restoreFallbackAfterCurrentAccessEndsForUser
export async function lockFamilyProjection(userId: string, query: QueryExecutor) {
  const { rows } = await query(sql`/* lockFamilyProjection */
    SELECT membership.id
    FROM memberships membership
    JOIN membership_sources source ON source.id = membership.membership_source_id
    WHERE membership.user_id = ${userId} AND membership.projection_ended_at IS NULL
      AND source.source_kind = 'family'
    FOR NO KEY UPDATE OF membership`)
  return (rows[0] as { id: string } | undefined)?.id
}
