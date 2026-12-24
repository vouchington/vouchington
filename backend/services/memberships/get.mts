import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { Membership, MembershipPlanSlug, MembershipStatus } from './types.mts'
import type { StripeMembershipSourceIdentity } from './create-types.mts'
export { getSkuByStripePriceIdForLifecycle } from './get-catalog.mts'
export {
  getMembershipRefundTargetByStripeSubscriptionId,
  getMembershipSourceCancelledAt,
  getMembershipSourceIdByMembershipId,
  getStripeSubscriptionIdByMembershipSourceId,
} from './refunds/index.mts'
export { getLatestMembershipByUserId } from './get-by-id.mts'
export { getMembershipHistory } from './history.mts'

export async function getUserActivePlan(
  userId: string,
  options?: QueryOptions,
): Promise<MembershipPlanSlug | null> {
  return (await getUserActiveMembership(userId, options))?.plan ?? null
}

export async function getUserActiveMembership(
  userId: string,
  options?: QueryOptions,
): Promise<Pick<Membership, 'plan' | 'expires_at'> | null> {
  const { rows } = await read(
    sql`/* getUserActivePlan */
    WITH selected AS MATERIALIZED (
      SELECT id FROM memberships
      WHERE user_id = ${userId} AND projection_ended_at IS NULL
    )
    SELECT
      plan,
      CASE
        WHEN status = 'past_due' OR stripe_subscription_id IS NOT NULL THEN NULL
        ELSE expires_at
      END AS expires_at
    FROM selected
    JOIN view_memberships membership ON membership.id = selected.id
    WHERE status IN ('active', 'past_due')
    LIMIT 1
    `,
    options,
  )
  return (rows[0] as Pick<Membership, 'plan' | 'expires_at'> | undefined) ?? null
}

export async function getMembershipByUserId(
  userId: string,
  options?: QueryOptions,
): Promise<Membership | null> {
  const { rows } = await read(
    sql`/* getMembershipByUserId */
    WITH selected AS MATERIALIZED (
      SELECT id FROM memberships
      WHERE user_id = ${userId} AND projection_ended_at IS NULL
    )
    SELECT membership.*
    FROM selected
    JOIN view_memberships membership ON membership.id = selected.id
    WHERE status IN ('active', 'past_due', 'paused')
    LIMIT 1
  `,
    options,
  )
  return (rows[0] as Membership) ?? null
}

/** The Stripe subscription on the member's unended projection, whatever its status. */
export async function getUnendedStripeMembership(
  userId: string,
  options?: QueryOptions,
): Promise<{ id: string; stripe_subscription_id: string } | null> {
  const { rows } = await read(
    sql`/* getUnendedStripeMembership */
    SELECT membership.id, membership.stripe_subscription_id
    FROM memberships projection
    INNER JOIN view_memberships membership ON membership.id = projection.id
    WHERE projection.user_id = ${userId} AND projection.projection_ended_at IS NULL
    LIMIT 1
  `,
    options,
  )
  const row = rows[0] as { id: string; stripe_subscription_id: string | null } | undefined
  return row?.stripe_subscription_id
    ? { id: row.id, stripe_subscription_id: row.stripe_subscription_id }
    : null
}

export async function getMembershipByStripeSubscriptionId(
  sourceIdentity: StripeMembershipSourceIdentity,
  options?: QueryOptions,
): Promise<Membership | null> {
  const { rows } = await write(
    sql`/* getMembershipByStripeSubscriptionId */
    SELECT membership.*
    FROM view_memberships membership
    INNER JOIN memberships projection ON projection.id = membership.id
    INNER JOIN membership_sources source ON source.id = projection.membership_source_id
    INNER JOIN membership_provider_lineages lineage
      ON lineage.id = source.membership_provider_lineage_id
    INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id
    WHERE source.source_kind = 'direct'
      AND context.provider = ${sourceIdentity.provider}
      AND context.environment = ${sourceIdentity.environment}
      AND context.application_id = ${sourceIdentity.applicationId}
      AND lineage.provider_lineage_id = ${sourceIdentity.providerLineageId}
    LIMIT 1
  `,
    options,
  )
  return (rows[0] as Membership) ?? null
}

/**
 * Returns the owner of a direct source whose projection was superseded by another source. Stripe
 * subscription updates must still reconcile that retained source authoritatively.
 */
export async function getRetainedDirectMembershipSourceByStripeIdentity(
  sourceIdentity: StripeMembershipSourceIdentity,
  options?: QueryOptions,
): Promise<{ membershipId: string | null; userId: string; status: MembershipStatus } | null> {
  const { rows } = await write(
    sql`/* getRetainedDirectMembershipSourceByStripeIdentity */
    SELECT source.user_id,
      (SELECT id FROM memberships
       WHERE membership_source_id = source.id
       ORDER BY id DESC
       LIMIT 1) AS membership_id,
      CASE
        WHEN source_state.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN source_state.expired_at IS NOT NULL THEN 'expired'
        WHEN source_state.paused_at IS NOT NULL THEN 'paused'
        WHEN source_state.past_due_at IS NOT NULL THEN 'past_due'
        ELSE 'active'
      END AS status
    FROM membership_sources source
    INNER JOIN membership_provider_lineages lineage
      ON lineage.id = source.membership_provider_lineage_id
    INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id
    INNER JOIN membership_source_states source_state
      ON source_state.membership_source_id = source.id
    WHERE source.source_kind = 'direct'
      AND source.user_id IS NOT NULL
      AND context.provider = ${sourceIdentity.provider}
      AND context.environment = ${sourceIdentity.environment}
      AND context.application_id = ${sourceIdentity.applicationId}
      AND lineage.provider_lineage_id = ${sourceIdentity.providerLineageId}
    LIMIT 1
  `,
    options,
  )
  const retained = rows[0] as
    | { membership_id: string | null; user_id: string; status: MembershipStatus }
    | undefined
  return retained
    ? { membershipId: retained.membership_id, userId: retained.user_id, status: retained.status }
    : null
}
