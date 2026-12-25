import Sentry from './sentry.mts'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

export type StripeSubscriptionLeftBillingContext = {
  /** The second subscription. */
  subscriptionId: string
  /**
   * The subscription the member held first. The membership stays on it, except for
   * `kept-subscription-replaced`, where it moved to the second one.
   */
  keptSubscriptionId: string
  keptSubscriptionStatus: string
  reason:
    | 'kept-subscription-not-current'
    | 'kept-subscription-replaced'
    | 'not-bought-through-checkout'
}

/**
 * A member is billed for two Stripe subscriptions and nothing cancels either, so an operator has to
 * look in Stripe. Each second subscription is its own Sentry issue. Carries only Stripe subscription
 * ids, never member data. The caller reports each one once.
 */
export function recordStripeSubscriptionLeftBilling(
  context: StripeSubscriptionLeftBillingContext,
): void {
  const { subscriptionId, keptSubscriptionId, keptSubscriptionStatus, reason } = context
  const extra = { subscriptionId, keptSubscriptionId, keptSubscriptionStatus }
  if (shouldLogToConsole()) {
    console.warn(
      '[memberships] second Stripe subscription left billing',
      consoleContext({ reason, ...extra }, context),
    )
  }
  Sentry.captureMessage('stripe_subscription_left_billing', {
    level: 'error',
    fingerprint: ['stripe_subscription_left_billing', subscriptionId],
    tags: { reason: 'stripe_subscription_left_billing', left_billing_reason: reason },
    extra,
  })
}
