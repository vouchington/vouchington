import type { QueryExecutor } from '@data-stores/psql'
import { recordStripeSubscriptionLeftBilling } from '@modules/on-error'
import sql from 'sql-template-strings'
import type Stripe from 'stripe'
import { recordIneligibleStripePurchaseCollisionWork } from '@services/memberships/ineligible-stripe-purchase-reversal/collision-work'
import type { StripeMembershipSourceIdentity } from '@services/memberships/create-types'
import type { Membership } from '@services/memberships/types'

export type KeptStripeSubscription = Pick<Stripe.Subscription, 'id' | 'status'>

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
  if (keptSubscription.status === 'canceled' || keptSubscription.status === 'incomplete_expired') {
    // The new subscription replaces the kept one once its cancellation is recorded, so a webhook
    // is retried until then. A Checkout return leaves that to the webhook.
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
        reason: keptIsCurrent ? 'not-bought-through-checkout' : 'kept-subscription-not-current',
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
      // The new subscription's start refunds every period it billed, and keeps redeliveries equal.
      collisionAt: new Date(subscription.start_date * 1_000),
    },
    query,
  )
  return null
}

/**
 * Marks the subscription on the kept one's source so later events for it stay quiet. The report goes
 * out before commit: a rolled-back mark repeats it on redelivery instead of losing it.
 */
async function reportSubscriptionLeftBilling(
  options: Parameters<typeof recordStripeSubscriptionLeftBilling>[0] & { membershipId: string },
  query: QueryExecutor,
): Promise<void> {
  const { membershipId, ...report } = options
  const { rows } = await query(sql`/* markStripeSubscriptionLeftBilling */
    UPDATE membership_sources AS source
    SET reported_left_billing_stripe_subscription_ids =
      array_append(source.reported_left_billing_stripe_subscription_ids, ${report.subscriptionId}::text)
    FROM memberships AS membership
    WHERE membership.id = ${membershipId}
      AND source.id = membership.membership_source_id
      AND ${report.subscriptionId}::text <> ALL(source.reported_left_billing_stripe_subscription_ids)
    RETURNING source.id
  `)
  if (rows.length > 0) recordStripeSubscriptionLeftBilling(report)
}
