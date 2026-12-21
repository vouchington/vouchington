import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type MembershipFact = {
  user_id: string
  membership_source_id: string
  membership_provider_lineage_id: string
  application_id: string
  environment: 'test' | 'production'
  membership_product_id: string
  effective_at: Date
  expires_at: Date | null
  cancelled_at: Date | null
  expired_at: Date | null
  past_due_at: Date | null
  paused_at: Date | null
  should_auto_renew: boolean
  received_at: Date
  is_live_mode: boolean
  provider_lineage_id: string
  subscription_id: string | null
  customer_id: string | null
  provider_account_id: string | null
}

export class MissingStripeMembershipFactContextError extends Error {
  override name = 'MissingStripeMembershipFactContextError'
}

class StripeMembershipEventNotIngestedError extends Error {
  override name = 'StripeMembershipEventNotIngestedError'
}

export type CheckoutReturn = {
  customerId: string
  subscriptionId: string
  observedAt: Date
  livemode: boolean
}

export async function getMembershipFactForStripeEvent(
  options: { stripeEventId: string; membershipId: string; checkoutReturn?: CheckoutReturn },
  query: QueryExecutor,
): Promise<MembershipFact | null> {
  if (!options.checkoutReturn)
    await assertStripeMembershipEventIngested(options.stripeEventId, query)
  return getMembershipFact(options, query)
}

async function assertStripeMembershipEventIngested(
  stripeEventId: string,
  query: QueryExecutor,
): Promise<void> {
  const { rows } = await query(
    sql`/* assertStripeMembershipEventIngested */ SELECT 1 FROM stripe_events WHERE stripe_event_id = ${stripeEventId}`,
  )
  if (!rows[0])
    throw new StripeMembershipEventNotIngestedError(
      `Stripe event ${stripeEventId} was not durably ingested`,
    )
}

async function getMembershipFact(
  options: { stripeEventId: string; membershipId: string; checkoutReturn?: CheckoutReturn },
  query: QueryExecutor,
): Promise<MembershipFact | null> {
  // A retrieved Checkout Session supplies its own evidence without inventing a webhook.
  const checkout = options.checkoutReturn
  const eventJoin = checkout
    ? sql`CROSS JOIN (SELECT ${checkout.observedAt}::timestamptz AS received_at,
        ${checkout.livemode}::boolean AS is_live_mode, ${checkout.subscriptionId}::text AS subscription_id,
        ${checkout.customerId}::text AS customer_id) event`
    : sql`INNER JOIN stripe_events event ON event.stripe_event_id = ${options.stripeEventId}`
  const { rows } = await query(
    sql`/* getStripeMembershipProviderFact */
    SELECT membership.user_id, source.id AS membership_source_id, source.membership_provider_lineage_id,
      context.application_id, context.environment, lineage.provider_lineage_id, lineage.provider_account_id, state.membership_product_id,
      state.effective_at, state.expires_at, state.cancelled_at, state.expired_at, state.past_due_at, state.paused_at,
      state.should_auto_renew, event.received_at, event.is_live_mode,
      event.subscription_id, event.customer_id
    FROM memberships membership
    INNER JOIN membership_sources source ON source.id = membership.membership_source_id
    INNER JOIN membership_source_states state ON state.membership_source_id = source.id
    INNER JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id
    INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id
    `.append(eventJoin).append(sql`
    WHERE membership.id = ${options.membershipId}
      AND source.source_kind = 'direct'
      AND context.provider = 'stripe'
  `),
  )
  return (rows[0] as MembershipFact | undefined) ?? null
}
