import Sentry from './sentry.mts'
import { logger } from '@ts-shared/utils/logger'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

export type StripeSubscriptionLeftBillingContext = {
  /** The second subscription. */
  subscriptionId: string
  /** The subscription the member held first. */
  keptSubscriptionId: string
  keptSubscriptionStatus: string
  reason:
    | 'kept-subscription-not-current'
    | 'kept-subscription-replaced'
    | 'second-subscription-not-entitling'
    | 'kept-subscription-missing'
    | 'not-bought-through-checkout'
}

/**
 * A second Stripe subscription may still bill, so an operator has to
 * look in Stripe. Each second subscription is its own Sentry issue. Carries only Stripe subscription
 * ids, never member data. The caller reports each one once per retention window.
 */
export function recordStripeSubscriptionLeftBilling(
  context: StripeSubscriptionLeftBillingContext,
): void {
  const { subscriptionId, keptSubscriptionId, keptSubscriptionStatus, reason } = context
  const extra = { subscriptionId, keptSubscriptionId, keptSubscriptionStatus }
  if (shouldLogToConsole()) {
    logger.warn('Second Stripe subscription left billing', {
      event: 'stripe_subscription_left_billing',
      ...consoleContext({ reason, ...extra }, context),
    })
  }
  Sentry.captureMessage('stripe_subscription_left_billing', {
    level: 'error',
    fingerprint: ['stripe_subscription_left_billing', subscriptionId],
    tags: { reason: 'stripe_subscription_left_billing', left_billing_reason: reason },
    extra,
  })
}
