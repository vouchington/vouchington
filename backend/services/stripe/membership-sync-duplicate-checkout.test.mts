import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as notificationEnqueues from '@queues/notifications/enqueues'
import * as stripeClient from '@modules/stripe/client'
import * as stripeCustomers from '@modules/stripe/customers'
import * as stripeSubscriptions from '@modules/stripe/subscriptions'
import { getMembershipByUserId } from '@services/memberships'
import { getIneligiblePurchaseReversalCase } from '@services/memberships/ineligible-stripe-purchase-reversal/case-read'
import { processStripePurchaseCollisionWork } from '@services/memberships/ineligible-stripe-purchase-reversal/process-collision-work'
import { createTestSku, createTestUser } from '@voucha/test-helpers'
import { readTestNotificationsForUser } from '@voucha/test-helpers/membership-notices'
import { makeStripeSubscriptionEvent } from '@voucha/test-helpers/services/stripe/membership-sync-event'
import { readTestStripePurchaseCollisionWorkForSubscription } from '@voucha/test-helpers/stripe-purchase-collision-work'
import { seedMembershipPurchaseIntentForRetention } from '@voucha/test-helpers/payment-operation-retention'
import { createStripeRefundSdkMock } from '@voucha/test-helpers/stripe-refund-sdk-mock'
import { insertStripeEvent } from './insert-event.mts'
import {
  confirmMembershipCheckout,
  ensureMembershipFromStripeSubscription,
} from './membership-sync.mts'

const livemode = false
const startedAt = Math.floor(Date.now() / 1000) - 60

describe('a second Stripe Checkout for one member', () => {
  beforeEach(() => vi.restoreAllMocks())
  afterEach(() => vi.restoreAllMocks())

  it('cancels and refunds in full the second subscription a member pays for', async () => {
    const { member, kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()
    await duplicate.deliver()
    await duplicate.deliver()

    await expect(getMembershipByUserId(member)).resolves.toMatchObject({
      stripe_subscription_id: kept.id,
    })
    const work = await readTestStripePurchaseCollisionWorkForSubscription(duplicate.id)
    expect(work).toEqual([expect.objectContaining({ winning_source_kind: 'direct' })])
    await expect(readTestStripePurchaseCollisionWorkForSubscription(kept.id)).resolves.toHaveLength(
      0,
    )

    const stripe = mockStripeBilling(duplicate)
    await processStripePurchaseCollisionWork(work[0]!.id)

    expect(stripe.cancel).toHaveBeenCalledExactlyOnceWith(duplicate.id)
    expect(stripe.createRefund).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ amount: 1_000, charge: duplicate.chargeId }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    await expect(
      getIneligiblePurchaseReversalCase({
        originatingInvoiceId: duplicate.invoiceId,
        providerEnvironment: 'test',
        providerApplicationId: 'voucha-web',
      }),
    ).resolves.toMatchObject({ qualifyingAmountMinorUnits: 1_000, refundCapMinorUnits: 1_000 })

    // Stripe's redelivery after the cancellation adds no work and no second notice.
    duplicate.subscription.status = 'canceled'
    await duplicate.deliver()
    await expect(
      readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
    ).resolves.toHaveLength(0)
    await expect(readTestNotificationsForUser(member)).resolves.toEqual([
      {
        kind: 'membership_duplicate_cancelled',
        params: { plan: 'plus' },
        target_path: '/my/membership',
      },
    ])
  })

  it('keeps the notice and finishes the reversal when the push cannot be queued', async () => {
    const { member, kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()
    await duplicate.deliver()
    const [work] = await readTestStripePurchaseCollisionWorkForSubscription(duplicate.id)
    mockStripeBilling(duplicate)
    const enqueue = vi
      .spyOn(notificationEnqueues, 'enqueueBulkDeliverNotificationPushIntents')
      .mockRejectedValueOnce(new Error('queue is unavailable'))

    await processStripePurchaseCollisionWork(work!.id)
    expect(enqueue).toHaveBeenCalledOnce()
    await expect(readTestNotificationsForUser(member)).resolves.toHaveLength(1)
    await expect(
      readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
    ).resolves.toHaveLength(0)
  })

  it('tells the member once, only after a failed refund succeeds', async () => {
    const { member, kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()
    await duplicate.deliver()
    const [work] = await readTestStripePurchaseCollisionWorkForSubscription(duplicate.id)
    const stripe = mockStripeBilling(duplicate)
    stripe.createRefund.mockRejectedValueOnce(new Error('Stripe is unavailable'))

    await expect(processStripePurchaseCollisionWork(work!.id)).rejects.toThrow(
      'Stripe is unavailable',
    )
    await expect(readTestNotificationsForUser(member)).resolves.toEqual([])

    await processStripePurchaseCollisionWork(work!.id)
    await processStripePurchaseCollisionWork(work!.id)

    await expect(readTestNotificationsForUser(member)).resolves.toHaveLength(1)
  })

  it('queues the refund when the duplicate is first seen on the Checkout return', async () => {
    const { member, kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()

    await expect(duplicate.confirmReturn(member)).resolves.toBe(true)

    await expect(
      readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
    ).resolves.toHaveLength(1)
  })

  it('retries until the kept subscription cancellation is recorded', async () => {
    const { member, kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()
    kept.subscription.status = 'canceled'

    await expect(duplicate.deliver()).rejects.toThrow('awaits the cancellation')
    await expect(duplicate.confirmReturn(member)).resolves.toBe(true)
    await expect(
      readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
    ).resolves.toHaveLength(0)
  })

  it.each(['past_due', 'created outside the product'])(
    'moves no money when the kept subscription is %s',
    async situation => {
      const { kept, duplicate } = await payTwoCheckouts()
      await kept.deliver()
      if (situation === 'past_due') kept.subscription.status = 'past_due'
      else duplicate.subscription.metadata = {}

      await duplicate.deliver()

      await expect(
        readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
      ).resolves.toHaveLength(0)
    },
  )
})

/** Two sessions stay payable after the first intent's window, so a member can pay both. */
async function payTwoCheckouts() {
  const { id: member } = await createTestUser()
  const sku = await createTestSku({
    provider_application_id: 'voucha-web',
    provider_environment: 'test',
  })
  const fixture = {
    applicationId: 'voucha-web',
    mappingId: sku.membership_provider_product_id,
    productId: sku.id,
    requestFingerprint: 'a'.repeat(64),
    userId: member,
  }
  const [first, second] = await Promise.all(
    [31, 0].map(async minutesAgo => {
      const createdAt = new Date(Date.now() - minutesAgo * 60_000)
      const checkoutId = `cs_${randomUUID()}`
      const id = await seedMembershipPurchaseIntentForRetention(
        fixture,
        createdAt,
        new Date(createdAt.getTime() + 30 * 60_000),
        'launched',
        { checkoutId },
      )
      return { id, checkoutId }
    }),
  )
  const subscriptions = new Map<string, TestSubscription>()
  vi.spyOn(stripeCustomers, 'getStripeCustomer').mockResolvedValue({
    metadata: { userId: member },
  } as never)
  vi.spyOn(stripeSubscriptions, 'getStripeSubscription').mockImplementation(
    async id => structuredClone(subscriptions.get(id)) as never,
  )
  const [kept, duplicate] = [first!, second!].map(intent => {
    const id = `sub_${randomUUID()}`
    const customerId = `cus_${id}`
    const intentId = intent.id
    const subscription: TestSubscription = {
      id,
      customer: customerId,
      livemode,
      status: 'active',
      cancel_at_period_end: false,
      start_date: startedAt,
      metadata: { membership_purchase_intent_id: intentId },
      items: {
        data: [
          {
            price: { id: sku.stripe_price_id, unit_amount: 1_000, currency: 'usd' },
            current_period_start: startedAt,
            current_period_end: startedAt + 2_592_000,
          },
        ],
      },
    }
    subscriptions.set(id, subscription)
    return {
      id,
      subscription,
      invoiceId: `in_${id}`,
      chargeId: `ch_${id}`,
      priceId: sku.stripe_price_id,
      async deliver() {
        const eventId = `evt_${randomUUID()}`
        const event = makeStripeSubscriptionEvent(eventId, id, livemode)
        Object.assign(event.data.object, { customer: customerId })
        await insertStripeEvent(event)
        await ensureMembershipFromStripeSubscription(eventId, id, customerId)
      },
      async confirmReturn(userId: string) {
        return confirmMembershipCheckout(userId, {
          id: intent.checkoutId,
          mode: 'subscription',
          livemode,
          payment_status: 'paid',
          customer: { id: customerId, metadata: { userId } },
          metadata: { membership_purchase_intent_id: intentId },
          subscription: structuredClone(subscription),
        } as never)
      },
    }
  })
  return { member, kept: kept!, duplicate: duplicate! }
}

type TestSubscription = {
  id: string
  customer: string
  livemode: boolean
  status: string
  cancel_at_period_end: boolean
  start_date: number
  metadata: Record<string, string>
  items: { data: object[] }
}

function mockStripeBilling(duplicate: {
  id: string
  invoiceId: string
  chargeId: string
  priceId: string
}) {
  const cancel = vi.fn<VitestLooseMock>().mockResolvedValue({})
  const createRefund = vi.fn<VitestLooseMock>().mockResolvedValue({
    id: `re_${duplicate.id}`,
    amount: 1_000,
    currency: 'usd',
    status: 'succeeded',
  })
  const invoice = {
    id: duplicate.invoiceId,
    status: 'paid',
    total: 1_000,
    currency: 'usd',
    created: startedAt,
    payments: {
      has_more: false,
      data: [
        {
          status: 'paid',
          amount_paid: 1_000,
          payment: { type: 'charge', charge: duplicate.chargeId },
        },
      ],
    },
  }
  const line = {
    id: `il_${duplicate.id}`,
    currency: 'usd',
    pricing: { price_details: { price: duplicate.priceId } },
    period: { start: startedAt, end: startedAt + 2_592_000 },
  }
  const emptyPage = vi.fn<VitestLooseMock>().mockResolvedValue({ data: [], has_more: false })
  const refundSdk = createStripeRefundSdkMock(createRefund)
  vi.spyOn(stripeClient, 'getStripeClient').mockReturnValue({
    on: refundSdk.on,
    off: refundSdk.off,
    invoices: {
      list: vi.fn<VitestLooseMock>().mockResolvedValue({ data: [invoice], has_more: false }),
      listLineItems: vi.fn<VitestLooseMock>().mockResolvedValue({ data: [line], has_more: false }),
    },
    refunds: { list: emptyPage, create: refundSdk.create },
    disputes: { list: emptyPage },
    subscriptions: { cancel },
  } as never)
  return { cancel, createRefund }
}
