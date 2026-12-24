import type { QueryExecutor } from '@data-stores/psql'
import type Stripe from 'stripe'
import { recordIneligibleStripePurchaseCollisionWork } from '@services/memberships/ineligible-stripe-purchase-reversal/collision-work'
import type { StripeMembershipSourceIdentity } from '@services/memberships/create-types'
import type { Membership } from '@services/memberships/types'

export type KeptStripeSubscription = Pick<Stripe.Subscription, 'id' | 'status'>

/**
 * A member holds one Stripe subscription. A second one bought through Checkout is queued to be
 * canceled and refunded in full. Subscriptions created outside the product are left alone.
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
  if (
    !keptSubscriptionId ||
    keptSubscriptionId === subscription.id ||
    !subscription.metadata?.membership_purchase_intent_id
  )
    return null
  if (keptSubscription?.id !== keptSubscriptionId) return keptSubscriptionId
  if (keptSubscription.status === 'canceled' || keptSubscription.status === 'incomplete_expired') {
    // The new subscription replaces the kept one once its cancellation is recorded, so a webhook
    // is retried until then. A Checkout return leaves that to the webhook.
    if (options.fromCheckoutReturn) return null
    throw new Error(
      `Stripe subscription ${subscription.id} awaits the cancellation of ${keptSubscriptionId}`,
    )
  }
  if (keptSubscription.status !== 'active' && keptSubscription.status !== 'trialing') return null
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
