import { isLockNotAvailable } from '@vouchington/postgres'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import { registerEntitlementEffectsAfterCommit } from '../entitlement-effects-after-commit.mts'
import { recordMembershipChange } from '../changes.mts'
import { restoreFallbackAfterCurrentAccessEndsInTransaction } from '../fallback/restore-after-current-access-ends.mts'
import { expireElapsedMemberships } from './expire-elapsed.mts'
import { closeActiveGrant } from './revoke-state.mts'

export class CompletedMembershipGrantError extends Error {
  override readonly name: string = 'CompletedMembershipGrantError'

  constructor() {
    super('Completed membership grants cannot be revoked')
  }
}

export type RevokedMembershipGrant = {
  alreadyRevoked: boolean
  grantId: string
  revokedAt: Date
  userId: string
}

export async function revokeMembershipGrant(
  currentUserId: string,
  grantId: string,
  reason: string,
): Promise<RevokedMembershipGrant | null> {
  const revocationReason = reason.trim()
  if (revocationReason.length < 1 || revocationReason.length > 1000)
    throw new RangeError('Revocation reason must be 1-1000 characters')
  try {
    return await runRevocation(currentUserId, grantId, revocationReason)
  } catch (err) {
    if (isLockNotAvailable(err))
      throw createHttpError(409, 'The membership grant is being updated. Try again.', {
        code: 'MEMBERSHIP_GRANT_BUSY',
        cause: err,
      })
    throw err
  }
}

async function runRevocation(currentUserId: string, grantId: string, revocationReason: string) {
  await using query = await beginTransaction()
  const outcome = await revokeGrantInTransaction(currentUserId, grantId, revocationReason, query)
  if (
    outcome.expired > 0 ||
    (outcome.kind === 'result' && outcome.result && !outcome.result.alreadyRevoked)
  )
    registerEntitlementEffectsAfterCommit(query)
  await query.commit()
  if (outcome.kind === 'completed') {
    throw new CompletedMembershipGrantError()
  }
  return outcome.result
}

async function revokeGrantInTransaction(
  currentUserId: string,
  grantId: string,
  reason: string,
  query: QueryExecutor,
): Promise<
  | { expired: number; kind: 'completed' }
  | { expired: number; kind: 'result'; result: RevokedMembershipGrant | null }
> {
  // Leave time for a lock conflict before shorter statement deadlines. Zero means no deadline.
  const { rows: userRows } = await query(sql`/* revokeMembershipGrant: find user */
    SELECT user_id, set_config('lock_timeout',
      GREATEST(1, LEAST(2000, (EXTRACT(EPOCH FROM
        NULLIF(current_setting('statement_timeout')::interval, INTERVAL '0')) * 750)::integer))::text, true)
    FROM membership_grants WHERE id = ${grantId}`)
  const userId = (userRows[0] as { user_id: string } | undefined)?.user_id
  if (!userId) return { expired: 0, kind: 'result', result: null }
  const { expired } = await expireElapsedMemberships(userId, query, { includeCoveredGrant: true })
  // lock-reason: prevents: account erasure revoking the grant between reading its revocation state and recording the administrator revocation; writer: terminateRetainedMembershipGrants and family fallback restore and reprojection.
  // FOR UPDATE must conflict with the fallback foreign key’s key-share lock so fallback cannot restore a revoked grant.
  const { rows } = await query(sql`/* revokeMembershipGrant: lock grant */
    SELECT grant_row.id, grant_row.user_id, grant_row.membership_source_id,
      grant_row.membership_product_id, grant_row.revoked_at,
      EXISTS (
        SELECT 1 FROM membership_grant_activation_periods activation
        WHERE activation.membership_grant_id = grant_row.id AND activation.ended_at IS NULL
      ) AS active,
      fn_membership_grant_remaining_duration(grant_row.id) >= INTERVAL '1 millisecond' AS remaining
    FROM membership_grants grant_row WHERE grant_row.id = ${grantId} FOR UPDATE`)
  const grant = rows[0] as
    | {
        active: boolean
        id: string
        membership_product_id: string
        membership_source_id: string
        remaining: boolean
        revoked_at: Date | null
        user_id: string
      }
    | undefined
  if (!grant) return { expired, kind: 'result', result: null }
  if (grant.revoked_at) {
    return {
      expired,
      kind: 'result',
      result: {
        grantId: grant.id,
        userId: grant.user_id,
        revokedAt: grant.revoked_at,
        alreadyRevoked: true,
      },
    }
  }
  // A completed revocation changes no entitlement; deliberately do not enqueue invalidation.
  if (!grant.active && !grant.remaining) return { kind: 'completed', expired }
  const { rows: revocations } = await query(sql`/* revokeMembershipGrant: revoke */
    UPDATE membership_grants
    SET revoked_at = clock_timestamp(), revoked_by_id = ${currentUserId}, revocation_reason = ${reason}
    WHERE id = ${grant.id} AND revoked_at IS NULL RETURNING revoked_at`)
  const revokedAt = (revocations[0] as { revoked_at: Date }).revoked_at
  const { rows: memberships } = await query(sql`/* revokeMembershipGrant: close projection */
    UPDATE memberships SET cancelled_at = ${revokedAt}, expired_at = NULL, past_due_at = NULL,
      paused_at = NULL, should_cancel_at_period_end = false
    WHERE user_id = ${grant.user_id} AND membership_source_id = ${grant.membership_source_id}
      AND projection_ended_at IS NULL
    RETURNING id, membership_product_id`)
  const membership = memberships[0] as { id: string; membership_product_id: string } | undefined
  if (!membership && grant.active) {
    const { rows: supersedingMemberships } = await query(
      sql`/* revokeMembershipGrant: find superseding projection */
        SELECT 1 FROM memberships membership
        INNER JOIN membership_sources source ON source.id = membership.membership_source_id
        WHERE membership.user_id = ${grant.user_id} AND membership.projection_ended_at IS NULL
          AND (source.source_kind = 'family' OR (source.source_kind = 'direct'
          AND membership.cancelled_at IS NULL AND membership.expired_at IS NULL
          AND membership.paused_at IS NULL))
        LIMIT 1`,
    )
    if (supersedingMemberships.length === 0)
      throw new Error('Active membership grant has no live projection')
  }
  if (!membership) {
    await closeActiveGrant(grant.id, grant.membership_source_id, revokedAt, query)
    return {
      expired,
      kind: 'result',
      result: {
        grantId: grant.id,
        userId: grant.user_id,
        revokedAt,
        alreadyRevoked: false,
      },
    }
  }
  // ast-grep-ignore: no-three-sequential-awaits -- close active grant and source state before revoke audit and outbox writes; finish revoked projection accounting before restoring fallback access
  await closeActiveGrant(grant.id, grant.membership_source_id, revokedAt, query)
  await recordMembershipChange({
    membershipId: membership.id,
    userId: grant.user_id,
    membershipSourceId: grant.membership_source_id,
    membershipGrantId: grant.id,
    changeType: 'admin_revoke',
    fromSkuId: membership.membership_product_id,
    cancelledAt: revokedAt,
    changedById: currentUserId,
    note: reason,
    query,
  })
  await restoreFallbackAfterCurrentAccessEndsInTransaction(grant.user_id, membership.id, query)
  return {
    expired,
    kind: 'result',
    result: {
      grantId: grant.id,
      userId: grant.user_id,
      revokedAt,
      alreadyRevoked: false,
    },
  }
}
