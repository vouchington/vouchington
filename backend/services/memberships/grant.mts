import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { MembershipPlanSlug } from './types.mts'
import { createMembership } from './create-membership.mts'

type GrantBlocker =
  | { kind: 'staff_grant'; grant_id: string }
  | { kind: 'paid_subscription' | 'family' | 'changed' }

export class MembershipGrantConflict extends Error {
  readonly code = 'MEMBERSHIP_GRANT_CONFLICT'
  readonly statusCode = 409

  readonly details: GrantBlocker

  constructor(details: GrantBlocker, cause: Error) {
    super('User already has an active membership', { cause })
    this.details = details
  }
}

// Read on the primary after rollback so a concurrent winner is visible even after a unique violation.
async function getGrantBlocker(userId: string): Promise<GrantBlocker> {
  const { rows } = await write<{
    source_kind: string | null
    grant_id: string | null
  }>(sql`/* getGrantBlocker */
    SELECT (
      SELECT s.source_kind FROM memberships m JOIN membership_sources s ON s.id = m.membership_source_id
      WHERE m.user_id = ${userId} AND m.projection_ended_at IS NULL AND m.cancelled_at IS NULL
        AND m.expired_at IS NULL AND m.paused_at IS NULL
        AND (s.source_kind <> 'family' OR m.expires_at > CURRENT_TIMESTAMP)
    ) AS source_kind, (
      SELECT membership_grant_id FROM membership_grant_activation_periods
      WHERE user_id = ${userId} AND ended_at IS NULL
    ) AS grant_id`)
  const blocker = rows[0]
  if (blocker?.source_kind === 'direct') return { kind: 'paid_subscription' }
  if (blocker?.source_kind === 'family') return { kind: 'family' }
  if (blocker?.grant_id) return { kind: 'staff_grant', grant_id: blocker.grant_id }
  return { kind: 'changed' }
}

export async function grantMembership(
  currentUserId: string,
  targetUserId: string,
  plan: MembershipPlanSlug,
  skuId: string,
  durationDays = 365,
  options?: { note?: string },
): Promise<{ id: string; grantId: string }> {
  let created
  try {
    created = await createMembership({
      userId: targetUserId,
      plan,
      skuId,
      grantedById: currentUserId,
      durationDays,
      note: options?.note,
    })
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'MEMBERSHIP_GRANT_CONFLICT')
      throw new MembershipGrantConflict(await getGrantBlocker(targetUserId), err)
    throw err
  }
  if (!created.grantId) throw new Error('Administrator membership has no grant')
  return { id: created.id, grantId: created.grantId }
}
