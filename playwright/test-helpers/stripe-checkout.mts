// oxlint-disable-next-line vitest/no-import-node-test -- This is the standalone Playwright API process.
import { mock } from 'node:test'

// The SDK requires a nonempty placeholder. A Stripe test-key prefix would switch
// the entire API away from the catalog seeded by Playwright global setup.
process.env.STRIPE_SECRET_KEY = 'playwright-checkout-fixture'

export async function installStripeCheckout() {
  const { getStripeClient } = await import('../../backend/modules/stripe/client.mts')
  const { paidMembershipCheckout } =
    await import('../../backend/test-helpers/membership-checkout.mts')
  mock.method(getStripeClient().checkout.sessions, 'retrieve', paidMembershipCheckout)
}
