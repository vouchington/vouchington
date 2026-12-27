import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import * as stripeCheckout from '@modules/stripe/checkout'
import * as stripeCustomers from '@modules/stripe/customers'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import { createRequest } from './api/server.mts'
import { createTestSku, createTestUser } from './index.mts'

type CheckoutStatus = 'open' | 'complete' | 'expired'

/**
 * A signed-in member with Plus and Pro on sale, and a Stripe that keeps the state of each checkout:
 * one checkout per idempotency key, and only an open checkout can be expired.
 */
export async function setupCheckoutMember() {
  const user = await createTestUser()
  // An intent takes the newest price of its product, so parallel files keep to separate products.
  const product = {
    interval: 'yearly',
    provider_application_id: 'voucha-web',
    provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
  } as const
  const pro = await createTestSku({ ...product, plan: 'pro' })
  const plus = await createTestSku({ ...product, plan: 'plus' })
  const statuses = new Map<string, CheckoutStatus>()
  const session = (id: string) =>
    ({ id, url: `https://checkout.stripe.test/${id}`, status: statuses.get(id) }) as never

  vi.spyOn(stripeCustomers, 'getOrCreateStripeCustomer').mockResolvedValue({
    id: `cus_${user.id}`,
  } as never)
  const createCheckoutSession = vi
    .spyOn(stripeCheckout, 'createCheckoutSession')
    .mockImplementation(async ({ idempotencyKey }) => {
      const id = `cs_${idempotencyKey ?? randomUUID()}`
      if (!statuses.has(id)) statuses.set(id, 'open')
      return session(id)
    })
  const retrieveCheckoutSession = vi
    .spyOn(stripeCheckout, 'retrieveCheckoutSession')
    .mockImplementation(async id => (statuses.has(id) ? session(id) : null))
  const expireCheckoutSession = vi
    .spyOn(stripeCheckout, 'expireCheckoutSession')
    .mockImplementation(async id => {
      if (statuses.get(id) !== 'open') throw new Error('Only open checkouts can be expired')
      statuses.set(id, 'expired')
      return session(id)
    })

  const request = createRequest()
  await request.authenticateAs(user)
  return {
    user,
    pro,
    plus,
    request,
    createCheckoutSession,
    retrieveCheckoutSession,
    expireCheckoutSession,
    startCheckout: (idempotencyKey: string, productId: string = pro.id) =>
      request
        .post('/api/v1/membership-purchase-intents')
        .send({ provider: 'stripe', product_id: productId, idempotency_key: idempotencyKey }),
    payableCheckouts: () => [...statuses].filter(([, status]) => status === 'open'),
    setCheckoutStatus: (checkoutUrl: string, status: CheckoutStatus) =>
      statuses.set(checkoutUrl.slice(checkoutUrl.lastIndexOf('/') + 1), status),
  }
}
