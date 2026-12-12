import type { QueryExecutor } from '@data-stores/psql'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import { closeActiveGrant } from '../grants/revoke-state.mts'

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
  grantedById: string | null | undefined,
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
    RETURNING source.source_kind`)
  if (!rows.length)
    throw createHttpError(409, 'User already has an active membership', {
      code: 'MEMBERSHIP_GRANT_CONFLICT',
    })
  if (!grantedById || (rows[0] as { source_kind: string }).source_kind !== 'family') return

  // A covered grant with time left must not resume after its replacement ends.
  const { rows: revoked } =
    await query(sql`/* retireInactiveProjectionForGrant: revoke covered grant */
    UPDATE membership_grants grant_row
    SET revoked_at = CURRENT_TIMESTAMP, revoked_by_id = ${grantedById},
      revocation_reason = 'Replaced by staff grant after family coverage ended'
    FROM membership_grant_activation_periods activation
    WHERE activation.user_id = ${userId} AND activation.ended_at IS NULL
      AND grant_row.id = activation.membership_grant_id AND grant_row.revoked_at IS NULL
    RETURNING grant_row.id, grant_row.membership_source_id, grant_row.revoked_at`)
  const grant = revoked[0] as
    | { id: string; membership_source_id: string; revoked_at: Date }
    | undefined
  if (grant) await closeActiveGrant(grant.id, grant.membership_source_id, grant.revoked_at, query)
}
