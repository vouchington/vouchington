// oxlint-disable-next-line vitest/no-import-node-test -- This is the standalone Playwright API process.
import { mock } from 'node:test'
import { STRIPE_REPLAY_SECRET_KEY } from '../../backend/test-helpers/stripe-replay.mts'

// Set the fixture key before the API loads its configuration.
process.env.STRIPE_SECRET_KEY = STRIPE_REPLAY_SECRET_KEY

export async function installStripeCheckout() {
  const { getStripeClient } = await import('../../backend/modules/stripe/client.mts')
  const { paidMembershipCheckout } =
    await import('../../backend/test-helpers/membership-checkout.mts')
  mock.method(getStripeClient().checkout.sessions, 'retrieve', paidMembershipCheckout)
}
