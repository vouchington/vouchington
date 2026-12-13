import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { MembershipChangeInput } from '../changes.mts'

type ClosedMembership = {
  id: string
  membership_product_id: string
  access_ended_at: Date
}

/** A paid term retired the old projection. Resume only the selected, previously active grant. */
export async function reprojectPausedGrant(
  userId: string,
  closedMembership: ClosedMembership,
  membershipSourceId: string,
  query: QueryExecutor,
): Promise<MembershipChangeInput | null> {
  // Finish the activation FK check before touching source state, matching revoke's grant-first order.
  const { rows: activations } = await query<{
    id: string
    remaining: string
  }>(sql`/* reprojectPausedGrant */
    WITH candidate AS (
      SELECT grant_row.id, grant_row.created_at,
        fn_membership_grant_remaining_duration(grant_row.id) AS remaining_duration
      FROM membership_grants grant_row
      INNER JOIN membership_source_states source_state
        ON source_state.membership_source_id = grant_row.membership_source_id
      WHERE grant_row.user_id = ${userId} AND grant_row.revoked_at IS NULL
        AND grant_row.membership_source_id = ${membershipSourceId}
        AND EXISTS (
          SELECT 1 FROM membership_grant_activation_periods previous
          WHERE previous.membership_grant_id = grant_row.id AND previous.ended_at IS NOT NULL
        )
        AND source_state.cancelled_at IS NULL AND source_state.expired_at IS NULL
        AND source_state.paused_at IS NULL
        AND fn_membership_grant_remaining_duration(grant_row.id) >= INTERVAL '1 millisecond'
        AND NOT EXISTS (
          SELECT 1 FROM membership_grant_activation_periods activation
          WHERE activation.membership_grant_id = grant_row.id
            AND activation.user_id = ${userId} AND activation.ended_at IS NULL
        )
    ), activated AS (
      INSERT INTO membership_grant_activation_periods (membership_grant_id, user_id, started_at)
      SELECT id, ${userId}, GREATEST(${closedMembership.access_ended_at}, created_at)
      FROM candidate
      RETURNING id, membership_grant_id
    )
    SELECT activated.id, candidate.remaining_duration::text AS remaining
    FROM activated JOIN candidate ON candidate.id = activated.membership_grant_id`)
  const activation = activations[0]
  if (!activation) return null
  const { rows } = await query(sql`/* reprojectPausedGrant: recheck after activation */
    UPDATE membership_source_states source_state
    SET effective_at = activated.started_at,
      expires_at = activated.started_at + ${activation.remaining}::interval,
      past_due_at = NULL, should_auto_renew = false
    FROM membership_grants candidate
    JOIN membership_grant_activation_periods activated ON activated.membership_grant_id = candidate.id
    WHERE activated.id = ${activation.id} AND activated.ended_at IS NULL
      AND candidate.revoked_at IS NULL AND source_state.membership_source_id = candidate.membership_source_id
      AND source_state.cancelled_at IS NULL AND source_state.expired_at IS NULL
      AND source_state.paused_at IS NULL
    RETURNING candidate.id AS membership_grant_id, candidate.membership_source_id,
      candidate.membership_product_id, candidate.granted_by_id, candidate.note,
      source_state.effective_at, source_state.expires_at`)
  const grant = rows[0] as
    | {
        effective_at: Date
        expires_at: Date
        membership_grant_id: string
        membership_product_id: string
        membership_source_id: string
        granted_by_id: string | null
        note: string | null
      }
    | undefined
  if (!grant) throw new Error('Membership grant became ineligible during activation')
  // ast-grep-ignore: no-three-sequential-awaits -- Retirement removes the old row from the unique live-user projection index so replacement INSERT can succeed; its returned id feeds the audit/outbox.
  await query(sql`/* reprojectPausedGrant: retire closed projection */
    UPDATE memberships SET projection_ended_at = CURRENT_TIMESTAMP
    WHERE id = ${closedMembership.id} AND projection_ended_at IS NULL`)
  const { rows: memberships } = await query(sql`/* reprojectPausedGrant: project grant */
    INSERT INTO memberships (
      user_id, membership_source_id, membership_product_id, effective_at, expires_at,
      cancelled_at, expired_at, past_due_at, paused_at, should_cancel_at_period_end
    ) VALUES (
      ${userId}, ${grant.membership_source_id}, ${grant.membership_product_id},
      ${grant.effective_at}, ${grant.expires_at}, NULL, NULL, NULL, NULL, false
    ) RETURNING id`)
  return {
    membershipId: (memberships[0] as { id: string }).id,
    userId,
    membershipSourceId: grant.membership_source_id,
    membershipGrantId: grant.membership_grant_id,
    changeType: 'admin_grant',
    fromSkuId: closedMembership.membership_product_id,
    toSkuId: grant.membership_product_id,
    changedById: grant.granted_by_id,
    note: grant.note,
  }
}
