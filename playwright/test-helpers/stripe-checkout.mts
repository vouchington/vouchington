// oxlint-disable-next-line vitest/no-import-node-test -- This is the standalone Playwright API process.
import { mock } from 'node:test'

// The SDK requires a nonempty placeholder. A Stripe test-key prefix would switch
// the entire API away from the catalog seeded by Playwright global setup.
process.env.STRIPE_SECRET_KEY = 'playwright-checkout-fixture'

type FixtureSession = { id: string; url: string; status: 'open' | 'expired' }

/**
 * Stripe for the API process. A checkout the API opens keeps its state here, one per idempotency
 * key, and only an open one can be expired. Any other id is a seeded checkout that was just paid.
 */
export async function installStripeCheckout() {
  const { getStripeClient } = await import('../../backend/modules/stripe/client.mts')
  const { paidMembershipCheckout } =
    await import('../../backend/test-helpers/membership-checkout.mts')
  const { overrideDynamicConfigFieldsForTest } =
    await import('../../backend/test-helpers/dynamic-config.mts')
  const { membershipBillingControls } =
    await import('../../backend/services/memberships/purchase-controls.mts')
  overrideDynamicConfigFieldsForTest(membershipBillingControls, { stripe_enabled: true })

  const { checkout, customers } = getStripeClient()
  const opened = new Map<string, FixtureSession>()
  mock.method(customers, 'search', async () => ({ data: [] }))
  mock.method(customers, 'create', async (params: { metadata: { userId: string } }) => ({
    id: `cus_${params.metadata.userId}`,
  }))
  mock.method(
    checkout.sessions,
    'create',
    async (_params: unknown, { idempotencyKey }: { idempotencyKey: string }) => {
      const id = `cs_open_${idempotencyKey.replaceAll(':', '_')}`
      const session = opened.get(id) ?? {
        id,
        url: `https://checkout.stripe.test/c/pay/${id}`,
        status: 'open',
      }
      opened.set(id, session)
      return session
    },
  )
  mock.method(
    checkout.sessions,
    'retrieve',
    async (id: string) => opened.get(id) ?? paidMembershipCheckout(id),
  )
  mock.method(checkout.sessions, 'expire', async (id: string) => {
    const session = opened.get(id)
    if (session?.status !== 'open') throw new Error('Only open checkouts can be expired')
    session.status = 'expired'
    return session
  })
}
