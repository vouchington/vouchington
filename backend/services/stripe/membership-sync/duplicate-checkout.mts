import type { QueryExecutor } from '@data-stores/psql'
import { recordStripeSubscriptionLeftBilling } from '@modules/on-error'
import sql from 'sql-template-strings'
import type Stripe from 'stripe'
import { getLatestMembershipByUserId } from '@services/memberships'
import { recordIneligibleStripePurchaseCollisionWork } from '@services/memberships/ineligible-stripe-purchase-reversal/collision-work'
import type { StripeMembershipSourceIdentity } from '@services/memberships/create-types'
import type { Membership } from '@services/memberships/types'

export type KeptStripeSubscription = {
  id: string
  status: Stripe.Subscription['status'] | 'resource_missing'
}

/**
 * A member holds one Stripe subscription. A second one bought through Checkout is queued to be
 * canceled and refunded in full. A second one that is left billing, because the kept one is failing
 * or it was created outside the product, is reported to operators once.
 *
 * Returns the kept subscription's id when the caller has yet to read it from Stripe: the database
 * may not have recorded its cancellation yet, and provider calls stay outside the transaction.
 */
export async function recordDuplicateStripeCheckoutWork(
  options: {
    userId: string
    customerId: string
    sourceIdentity: StripeMembershipSourceIdentity
    subscription: Stripe.Subscription
    membership: Membership
    keptSubscription?: KeptStripeSubscription
    fromCheckoutReturn: boolean
  },
  query: QueryExecutor,
): Promise<string | null> {
  const { subscription, membership, keptSubscription } = options
  const keptSubscriptionId = membership.stripe_subscription_id
  if (!keptSubscriptionId || keptSubscriptionId === subscription.id) return null
  const boughtThroughCheckout = !!subscription.metadata?.membership_purchase_intent_id
  if (keptSubscription?.id !== keptSubscriptionId) return keptSubscriptionId
  if (keptSubscription.status === 'resource_missing' && !boughtThroughCheckout) return null
  if (keptSubscription.status === 'canceled' || keptSubscription.status === 'incomplete_expired') {
    // The new subscription replaces the kept one once its cancellation is recorded, so a Checkout
    // purchase's webhook is retried until then. A Checkout return leaves that to the webhook.
    if (options.fromCheckoutReturn || !boughtThroughCheckout) return null
    throw new Error(
      `Stripe subscription ${subscription.id} awaits the cancellation of ${keptSubscriptionId}`,
    )
  }
  const keptIsCurrent =
    keptSubscription.status === 'active' || keptSubscription.status === 'trialing'
  if (!keptIsCurrent || !boughtThroughCheckout) {
    await reportSubscriptionLeftBilling(
      {
        membershipId: membership.id,
        subscriptionId: subscription.id,
        keptSubscriptionId,
        keptSubscriptionStatus: keptSubscription.status,
        reason:
          keptSubscription.status === 'resource_missing'
            ? 'kept-subscription-missing'
            : keptIsCurrent
              ? 'not-bought-through-checkout'
              : 'kept-subscription-not-current',
      },
      query,
    )
    return null
  }
  await recordIneligibleStripePurchaseCollisionWork(
    {
      userId: options.userId,
      sourceIdentity: { ...options.sourceIdentity, providerAccountId: options.customerId },
      winningSourceKind: 'direct',
      winningPlan: membership.plan,
      duplicateCheckout: true,
      // The new subscription's start refunds every period it billed, and keeps redeliveries equal.
      collisionAt: new Date(subscription.start_date * 1_000),
    },
    query,
  )
  return null
}

/**
 * A recorded `unpaid` status, or an ended paused period, drops the earlier subscription from the
 * member's current access, so an entitling subscription replaces it while Stripe can still collect on it. That is
 * reported to operators once. Returns the earlier subscription's id when the caller has yet to read
 * it from Stripe.
 */
export async function reportReplacedStripeSubscription(
  options: {
    userId: string
    subscription: Stripe.Subscription
    currentMembership: Membership | null
    keptSubscription?: KeptStripeSubscription
  },
  query: QueryExecutor,
): Promise<string | null> {
  const { subscription, keptSubscription } = options
  if (subscription.status === 'canceled' || subscription.status === 'incomplete_expired')
    return null
  const replaced =
    options.currentMembership ?? (await getLatestMembershipByUserId(options.userId, { query }))
  const replacedSubscriptionId = replaced?.stripe_subscription_id
  if (!replacedSubscriptionId || replacedSubscriptionId === subscription.id) return null
  if (keptSubscription?.id !== replacedSubscriptionId) return replacedSubscriptionId
  // An `incomplete` one has collected nothing and Stripe expires it within a day.
  if (
    ['resource_missing', 'canceled', 'incomplete_expired', 'incomplete'].includes(
      keptSubscription.status,
    )
  )
    return null
  await reportSubscriptionLeftBilling(
    {
      membershipId: replaced.id,
      subscriptionId: subscription.id,
      keptSubscriptionId: replacedSubscriptionId,
      keptSubscriptionStatus: keptSubscription.status,
      // Later observations use the retained source and do not revisit this decision.
      reason: ['incomplete', 'paused', 'unpaid'].includes(subscription.status)
        ? 'second-subscription-not-entitling'
        : 'kept-subscription-replaced',
    },
    query,
  )
  return null
}

/**
 * Records the subscription against the kept one's source so later events for it stay quiet. The
 * report goes out before commit: a rolled-back record repeats it on redelivery instead of losing it.
 */
async function reportSubscriptionLeftBilling(
  options: Parameters<typeof recordStripeSubscriptionLeftBilling>[0] & { membershipId: string },
  query: QueryExecutor,
): Promise<void> {
  const { membershipId, ...report } = options
  const { rows } = await query(sql`/* recordStripeSubscriptionLeftBilling */
    INSERT INTO membership_source_left_billing_subscriptions (
      membership_source_id, stripe_subscription_id
    )
    SELECT membership_source_id, ${report.subscriptionId}
    FROM memberships
    WHERE id = ${membershipId}
    ON CONFLICT (membership_source_id, stripe_subscription_id) DO NOTHING
    RETURNING membership_source_id
  `)
  if (rows.length > 0) recordStripeSubscriptionLeftBilling(report)
}
