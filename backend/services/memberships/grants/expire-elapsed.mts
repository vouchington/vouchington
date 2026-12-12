import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { recordMembershipChanges, type MembershipChangeInput } from '../changes.mts'
import { restoreFallbackAfterCurrentAccessEndsForUser } from '../fallback/restore-after-current-access-ends.mts'
export type MembershipExpiryResult = { expired: number; hasMore: boolean }

/** Expire the current grant or a specific grant projection retired by family access. */
export async function expireElapsedMemberships(
  userId: string,
  query: QueryExecutor,
  options: { expiresThrough?: Date; includeCoveredGrant?: boolean } = {},
): Promise<MembershipExpiryResult> {
  const { rows } = await query(
    sql`/* expireElapsedMemberships */
    UPDATE memberships membership
    SET expired_at = membership.expires_at, cancelled_at = NULL, past_due_at = NULL,
      paused_at = NULL, should_cancel_at_period_end = false
    FROM membership_sources source
    WHERE source.id = membership.membership_source_id AND source.source_kind = 'admin_grant'
      AND membership.user_id = ${userId}
      AND (membership.projection_ended_at IS NULL
        OR (${options.includeCoveredGrant ?? false} AND membership.id = (
            SELECT covered.id
            FROM membership_grant_activation_periods activation
            JOIN membership_grants grant_row ON grant_row.id = activation.membership_grant_id
            JOIN memberships covered ON covered.membership_source_id = grant_row.membership_source_id
            WHERE activation.user_id = ${userId} AND activation.ended_at IS NULL
            ORDER BY covered.projection_ended_at DESC NULLS FIRST, covered.id DESC
            LIMIT 1
          )))
      AND membership.cancelled_at IS NULL AND membership.expired_at IS NULL
      AND membership.expires_at IS NOT NULL
      AND membership.expires_at <= COALESCE(${options.expiresThrough ?? null}::timestamptz, CURRENT_TIMESTAMP)
    RETURNING membership.id, membership.membership_source_id, membership.membership_product_id,
      membership.expires_at, membership.projection_ended_at`,
  )
  // A family projection can cover the user's sole open activation while its clock runs.
  const membership = rows[0] as
    | {
        projection_ended_at: Date | null
        expires_at: Date
        id: string
        membership_product_id: string
        membership_source_id: string
      }
    | undefined
  if (!membership) return { expired: 0, hasMore: false }
  // Match pauseOpenGrantActivations when a paid purchase overlaps grant expiry.
  await query(sql`/* expireElapsedMemberships: close activation */
    UPDATE membership_grant_activation_periods activation
    SET ended_at = ${membership.expires_at}
    FROM membership_grants grant_row
    WHERE grant_row.membership_source_id = ${membership.membership_source_id}
      AND activation.membership_grant_id = grant_row.id AND activation.ended_at IS NULL`)
  await query(sql`/* expireElapsedMemberships: close source */
    UPDATE membership_source_states
    SET cancelled_at = NULL, expired_at = ${membership.expires_at},
      past_due_at = NULL, paused_at = NULL, should_auto_renew = false
    WHERE membership_source_id = ${membership.membership_source_id}`)
  const changes: MembershipChangeInput[] = [
    {
      membershipId: membership.id,
      userId,
      changeType: 'expiration',
      fromSkuId: membership.membership_product_id,
      expiredAt: membership.expires_at,
    },
  ]
  if (membership.projection_ended_at === null) {
    const fallback = await restoreFallbackAfterCurrentAccessEndsForUser(
      userId,
      membership.id,
      query,
    )
    if (fallback) changes.push(fallback)
  }
  await recordMembershipChanges(changes, { query })
  return { expired: 1, hasMore: false }
}
