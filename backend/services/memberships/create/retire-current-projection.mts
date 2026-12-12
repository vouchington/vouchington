import type { QueryExecutor } from '@data-stores/psql'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'

export async function retireCurrentMembershipProjection(
  userId: string,
  query: QueryExecutor,
): Promise<void> {
  await query(sql`/* retireCurrentMembershipProjection */
    UPDATE memberships
    SET projection_ended_at = CURRENT_TIMESTAMP
    WHERE user_id = ${userId} AND projection_ended_at IS NULL`)
}

/** Recheck the exact projection at write time. A replacement or reactivation wins the race. */
export async function retireInactiveProjectionForGrant(
  userId: string,
  membershipId: string,
  query: QueryExecutor,
): Promise<void> {
  const { rows } = await query(sql`/* retireInactiveProjectionForGrant */
    UPDATE memberships membership
    SET projection_ended_at = CURRENT_TIMESTAMP
    FROM membership_sources source
    WHERE membership.id = ${membershipId} AND membership.user_id = ${userId}
      AND membership.projection_ended_at IS NULL AND source.id = membership.membership_source_id
      AND (membership.cancelled_at IS NOT NULL OR membership.expired_at IS NOT NULL
        OR membership.paused_at IS NOT NULL
        OR (source.source_kind = 'family' AND membership.expires_at <= CURRENT_TIMESTAMP))
    RETURNING membership.id`)
  if (!rows.length)
    throw createHttpError(409, 'User already has an active membership', {
      code: 'MEMBERSHIP_GRANT_CONFLICT',
    })
}
