import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestSku, createTestUser, getTestMembershipRaw } from '@voucha/test-helpers'
import { seedMembershipPurchaseIntentForRetention } from '@voucha/test-helpers/payment-operation-retention'
import { createStripeEvent } from '@voucha/test-helpers/membership-stripe-fixtures'
import {
  createMembership,
  getMembershipHistory,
  getMembershipByStripeSubscriptionId,
} from '@services/memberships'
import { getStripeMembershipSourceIdentity } from '@services/memberships/create-types'
import { insertStripeEvent } from './insert-event.mts'

vi.mock<typeof import('@modules/stripe/customers')>(
  import('@modules/stripe/customers'),
  async importOriginal => ({
    ...(await importOriginal()),
    getStripeCustomer: vi.fn<VitestLooseMock>(),
  }),
)

vi.mock<typeof import('@modules/stripe/subscriptions')>(
  import('@modules/stripe/subscriptions'),
  async importOriginal => ({
    ...(await importOriginal()),
    getStripeSubscription: vi.fn<VitestLooseMock>(),
  }),
)

import { getStripeCustomer } from '@modules/stripe/customers'
import { getStripeSubscription } from '@modules/stripe/subscriptions'
import {
  confirmMembershipCheckout,
  ensureMembershipFromStripeSubscription,
} from './membership-sync.mts'

const mockGetStripeCustomer = vi.mocked(getStripeCustomer)
const mockGetStripeSubscription = vi.mocked(getStripeSubscription)

describe('Stripe Checkout membership activation', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ['return', 'new'],
    ['webhook', 'new'],
    ['return', 'paused'],
    ['webhook', 'paused'],
    ['return', 'cancelled'],
    ['webhook', 'cancelled'],
  ] as const)('activates once with %s first for a %s source', async (first, initial) => {
    const member = await createTestUser()
    const other = await createTestUser()
    const sku = await createTestSku({
      plan: 'plus',
      provider_environment: 'test',
      provider_application_id: 'voucha-web',
    })
    const id = `cs_test_${randomUUID()}`
    const intentId = await seedMembershipPurchaseIntentForRetention(
      {
        applicationId: 'voucha-web',
        mappingId: sku.membership_provider_product_id,
        productId: sku.id,
        requestFingerprint: 'a'.repeat(64),
        userId: member.id,
      },
      new Date(),
      new Date(Date.now() + 1800000),
      'launched',
      { checkoutId: id },
    )
    const customer = { id: `cus_${randomUUID()}`, metadata: { userId: member.id } }
    const metadata = { membership_purchase_intent_id: intentId }
    const subscription = {
      id: `sub_${randomUUID()}`,
      customer: customer.id,
      metadata,
      livemode: false,
      status: 'active',
      cancel_at_period_end: false,
      items: { data: [{ price: { id: sku.stripe_price_id, unit_amount: 1000, currency: 'usd' } }] },
    }
    const session = {
      id,
      customer,
      subscription,
      metadata,
      mode: 'subscription',
      livemode: false,
      payment_status: 'paid',
    }
    const identity = getStripeMembershipSourceIdentity({
      stripeSubscriptionId: subscription.id,
      providerEnvironment: 'test',
    })
    await expect(confirmMembershipCheckout(other.id, session as never)).resolves.toBe(false)
    await expect(
      confirmMembershipCheckout(member.id, { ...session, id: 'cs_wrong' } as never),
    ).resolves.toBe(false)
    await expect(
      confirmMembershipCheckout(member.id, { ...session, payment_status: 'unpaid' } as never),
    ).resolves.toBe(true)
    expect(await getMembershipByStripeSubscriptionId(identity)).toBeNull()
    if (initial !== 'new') {
      await createMembership({
        userId: member.id,
        plan: 'plus',
        skuId: sku.id,
        stripeSubscriptionId: subscription.id,
        stripeCustomerId: customer.id,
        providerEnvironment: 'test',
        providerApplicationId: 'voucha-web',
        status: initial,
      })
    }
    mockGetStripeCustomer.mockResolvedValue(customer as never)
    mockGetStripeSubscription.mockResolvedValue(subscription as never)
    const event = createStripeEvent('checkout.session.completed', {
      id,
      subscription: subscription.id,
      customer: customer.id,
    })
    await insertStripeEvent(event)
    const webhook = () =>
      ensureMembershipFromStripeSubscription(
        event.id,
        subscription.id,
        customer.id,
        undefined,
        true,
      )
    const confirm = () => confirmMembershipCheckout(member.id, session as never)
    await (first === 'return' ? confirm() : webhook())
    const activated = await getMembershipByStripeSubscriptionId(identity)
    expect(activated).toMatchObject({ user_id: member.id, status: 'active' })
    // The membership view shows the plan's newest price, which other tests can add to at any time.
    const stored = await getTestMembershipRaw(activated!.id)
    expect(stored).toMatchObject({ user_id: member.id, status: 'active' })
    const history = (await getMembershipHistory(member.id)).results
    await (first === 'return' ? webhook() : confirm())
    expect(await getTestMembershipRaw(activated!.id)).toEqual(stored)
    expect((await getMembershipHistory(member.id)).results).toEqual(history)
    expect(history).toHaveLength(initial === 'new' ? 1 : 2)
    expect(history).toContainEqual(
      expect.objectContaining({
        stripe_event_id: first === 'webhook' ? event.id : null,
        ...(initial === 'cancelled' ? { change_type: 'reactivation' } : {}),
      }),
    )
    expect(mockGetStripeSubscription).toHaveBeenCalledTimes(1)
    expect(mockGetStripeCustomer).toHaveBeenCalledTimes(1)
  })
})
