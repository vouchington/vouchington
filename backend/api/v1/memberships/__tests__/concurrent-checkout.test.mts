import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as stripeCheckout from '@modules/stripe/checkout'
import * as stripeCustomers from '@modules/stripe/customers'
import { membershipBillingControls } from '@services/memberships/purchase-controls'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import {
  createTestSku,
  createTestUser,
  lapseTestMembershipPurchaseIntent,
  markTestMembershipPurchaseIntentFailed,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

describe('concurrent membership purchase starts', () => {
  let restoreControls: () => void
  beforeEach(() => {
    vi.restoreAllMocks()
    restoreControls = overrideDynamicConfigFieldsForTest(membershipBillingControls, {
      stripe_enabled: true,
    })
  })
  afterEach(() => {
    restoreControls()
    vi.restoreAllMocks()
  })

  it('opens one checkout when two requests with different keys arrive together', async () => {
    const member = await setupMember()

    const responses = await Promise.all([randomUUID(), randomUUID()].map(member.startCheckout))

    expect(responses.map(response => response.status).toSorted((a, b) => a - b)).toEqual([201, 409])
    expect(responses.find(response => response.status === 409)?.body).toMatchObject({
      eligible_at: expect.any(String),
      management: null,
    })
    expect(member.createCheckoutSession).toHaveBeenCalledOnce()
  })

  it('replays one intent when two requests with the same key arrive together', async () => {
    const member = await setupMember()
    const idempotencyKey = randomUUID()

    const responses = await Promise.all([idempotencyKey, idempotencyKey].map(member.startCheckout))

    expect(responses.map(response => response.status).toSorted((a, b) => a - b)).toEqual([200, 201])
    expect(responses[0]!.body.purchase_intent.id).toBe(responses[1]!.body.purchase_intent.id)
  })

  it('lets a member start again once an intent fails or its window lapses', async () => {
    const member = await setupMember()
    const failed = await member.startCheckout(randomUUID()).expect(201)
    await markTestMembershipPurchaseIntentFailed(failed.body.purchase_intent.id)
    const abandoned = await member.startCheckout(randomUUID()).expect(201)
    await lapseTestMembershipPurchaseIntent(abandoned.body.purchase_intent.id)

    await member.startCheckout(randomUUID()).expect(201)
  })
})

async function setupMember() {
  const user = await createTestUser()
  // An intent takes the newest price of its product, so parallel files keep to separate products.
  const sku = await createTestSku({
    plan: 'pro',
    interval: 'yearly',
    provider_application_id: 'voucha-web',
    provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
  })
  vi.spyOn(stripeCustomers, 'getOrCreateStripeCustomer').mockResolvedValue({
    id: `cus_${user.id}`,
  } as never)
  const createCheckoutSession = vi
    .spyOn(stripeCheckout, 'createCheckoutSession')
    .mockImplementation(
      async () => ({ id: `cs_${randomUUID()}`, url: 'https://checkout.stripe.test/s' }) as never,
    )
  const request = createRequest()
  await request.authenticateAs(user)
  const startCheckout = (idempotencyKey: string) =>
    request
      .post('/api/v1/membership-purchase-intents')
      .send({ provider: 'stripe', product_id: sku.id, idempotency_key: idempotencyKey })
  return { startCheckout, createCheckoutSession }
}
