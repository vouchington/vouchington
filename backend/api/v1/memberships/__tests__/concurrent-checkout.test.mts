import { randomUUID } from 'node:crypto'
import type { Response } from 'supertest'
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
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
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

    const responses = await Promise.all(
      [randomUUID(), randomUUID()].map(key => member.startCheckout(key)),
    )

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

    const responses = await Promise.all(
      [idempotencyKey, idempotencyKey].map(key => member.startCheckout(key)),
    )

    expect(responses.map(response => response.status).toSorted((a, b) => a - b)).toEqual([200, 201])
    expect(responses[0]!.body.purchase_intent.id).toBe(responses[1]!.body.purchase_intent.id)
  })

  // Each request reads by key, reads for another open intent, then inserts. The hook commits the
  // first request inside the second one's transaction, just before the named statement.
  describe.each(['getConflictingPurchaseIntent', 'createMembershipPurchaseIntent.insert'])(
    'when another request commits before %s',
    statement => {
      it('replays the same key while the first request is still opening its checkout', async () => {
        const member = await setupMember()
        const idempotencyKey = randomUUID()
        const opening = Promise.withResolvers<void>()
        const release = Promise.withResolvers<void>()
        // Stripe returns one checkout for one idempotency key, so both calls get the same one.
        const session = { id: `cs_${randomUUID()}`, url: 'https://checkout.stripe.test/s' } as never
        member.createCheckoutSession.mockResolvedValue(session).mockImplementationOnce(async () => {
          opening.resolve()
          await release.promise
          return session
        })
        let first: Promise<Response> | undefined
        const restore = runBeforePostgresStatementForTest(statement, async () => {
          first = member.startCheckout(idempotencyKey).then(response => response)
          await Promise.race([opening.promise, first])
        })

        const second = await member.startCheckout(idempotencyKey)
        release.resolve()
        restore()

        expect(second.status).toBe(200)
        expect((await first!).status).toBe(201)
        expect((await first!).body.purchase_intent).toMatchObject({
          id: second.body.purchase_intent.id,
          launch: second.body.purchase_intent.launch,
        })
        expect(
          member.createCheckoutSession.mock.calls.map(([params]) => params.idempotencyKey),
        ).toEqual(Array(2).fill(`membership-intent:${second.body.purchase_intent.id}:checkout`))
      })

      it('refuses a different key until the committed window ends', async () => {
        const member = await setupMember()
        const restore = runBeforePostgresStatementForTest(statement, async () => {
          await member.startCheckout(randomUUID()).expect(201)
        })

        const second = await member.startCheckout(randomUUID())
        restore()

        expect(second.status).toBe(409)
        expect(second.body).toMatchObject({ eligible_at: expect.any(String), management: null })
        expect(member.createCheckoutSession).toHaveBeenCalledOnce()
      })

      it('refuses the same key for a different product', async () => {
        const member = await setupMember()
        const idempotencyKey = randomUUID()
        const restore = runBeforePostgresStatementForTest(statement, async () => {
          await member.startCheckout(idempotencyKey).expect(201)
        })

        const second = await member.startCheckout(idempotencyKey, randomUUID())
        restore()

        expect(second.status).toBe(409)
        expect(second.body).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' })
        expect(member.createCheckoutSession).toHaveBeenCalledOnce()
      })
    },
  )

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
  const startCheckout = (idempotencyKey: string, productId: string = sku.id) =>
    request
      .post('/api/v1/membership-purchase-intents')
      .send({ provider: 'stripe', product_id: productId, idempotency_key: idempotencyKey })
  return { startCheckout, createCheckoutSession }
}
