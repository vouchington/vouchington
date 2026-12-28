import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as onError from '@modules/on-error'
import * as stripeClient from '@modules/stripe/client'
import { getMembershipByUserId } from '@services/memberships'
import { getIneligiblePurchaseReversalCase } from '@services/memberships/ineligible-stripe-purchase-reversal/case-read'
import { processStripePurchaseCollisionWork } from '@services/memberships/ineligible-stripe-purchase-reversal/process-collision-work'
import { readTestNotificationsForUser } from '@voucha/test-helpers/membership-notices'
import { readTestStripePurchaseCollisionWorkForSubscription } from '@voucha/test-helpers/stripe-purchase-collision-work'
import { createStripeRefundSdkMock } from '@voucha/test-helpers/stripe-refund-sdk-mock'
import { payTwoCheckouts, startedAt } from '@voucha/test-helpers/services/stripe/two-checkouts'

describe('a second Stripe Checkout for one member', () => {
  beforeEach(() => vi.restoreAllMocks())
  afterEach(() => vi.restoreAllMocks())

  it('cancels and refunds in full the second subscription a member pays for', async () => {
    const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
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
    expect(signal).not.toHaveBeenCalled()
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

  it.each(['incomplete', 'paused', 'unpaid'])(
    'does not claim a move when the second subscription is %s',
    async status => {
      const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
      const { kept, duplicate } = await payTwoCheckouts()
      await kept.deliver()
      kept.subscription.status = 'unpaid'
      await kept.deliver()
      duplicate.subscription.status = status
      await duplicate.deliver()
      expect(signal).toHaveBeenCalledExactlyOnceWith({
        subscriptionId: duplicate.id,
        keptSubscriptionId: kept.id,
        keptSubscriptionStatus: 'unpaid',
        reason: 'second-subscription-not-entitling',
      })
      duplicate.subscription.status = 'active'
      await duplicate.deliver()
      expect(signal).toHaveBeenCalledTimes(1)
    },
  )

  it.each(['Checkout', 'outside Checkout'])(
    'reports a missing current subscription once without reversing a purchase (%s)',
    async purchase => {
      const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
      const { member, kept, duplicate } = await payTwoCheckouts()
      await kept.deliver()
      if (purchase === 'outside Checkout') duplicate.subscription.metadata = {}
      kept.forget()
      await duplicate.deliver()
      await duplicate.deliver()
      expect(signal).toHaveBeenCalledExactlyOnceWith({
        subscriptionId: duplicate.id,
        keptSubscriptionId: kept.id,
        keptSubscriptionStatus: 'resource_missing',
        reason: 'kept-subscription-missing',
      })
      await expect(getMembershipByUserId(member)).resolves.toMatchObject({
        stripe_subscription_id: kept.id,
      })
      await expect(
        readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
      ).resolves.toHaveLength(0)
    },
  )

  it.each([
    ['past_due', 'past_due', 'kept-subscription-not-current'],
    ['unpaid', 'unpaid', 'kept-subscription-replaced'],
    ['paused', 'paused', 'kept-subscription-not-current'],
    ['an ended paused period', 'paused', 'kept-subscription-replaced'],
    ['created outside the product', 'active', 'not-bought-through-checkout'],
  ] as const)(
    'moves no money and tells an operator once when the case is %s',
    async (situation, keptStatus, reason) => {
      const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
      const { member, kept, duplicate } = await payTwoCheckouts()
      await kept.deliver()
      kept.subscription.status = keptStatus
      const [item] = kept.subscription.items.data as { current_period_end: number }[]
      if (situation === 'an ended paused period') item!.current_period_end = startedAt + 1
      await kept.deliver()
      if (situation === 'created outside the product') duplicate.subscription.metadata = {}

      await duplicate.deliver()
      await duplicate.deliver()

      expect(signal).toHaveBeenCalledExactlyOnceWith({
        subscriptionId: duplicate.id,
        keptSubscriptionId: kept.id,
        keptSubscriptionStatus: keptStatus,
        reason,
      })
      await expect(
        readTestStripePurchaseCollisionWorkForSubscription(duplicate.id),
      ).resolves.toHaveLength(0)
      await expect(readTestNotificationsForUser(member)).resolves.toEqual([])
    },
  )

  it('tells no operator about a member with one subscription', async () => {
    const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
    const { kept } = await payTwoCheckouts()

    await kept.deliver()
    await kept.deliver()

    expect(signal).not.toHaveBeenCalled()
  })

  it.each([
    ['canceled', 'canceled'],
    ['never paid for', 'incomplete'],
  ])('tells no operator when the kept subscription is %s', async (_situation, keptStatus) => {
    const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
    const { kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()
    kept.subscription.status = keptStatus
    await kept.deliver()
    duplicate.subscription.metadata = {}

    await duplicate.deliver()

    expect(signal).not.toHaveBeenCalled()
  })

  it('still moves the membership when Stripe no longer knows the unpaid subscription', async () => {
    const signal = vi.spyOn(onError, 'recordStripeSubscriptionLeftBilling')
    const { member, kept, duplicate } = await payTwoCheckouts()
    await kept.deliver()
    kept.subscription.status = 'unpaid'
    await kept.deliver()
    kept.forget()

    await duplicate.deliver()

    await expect(getMembershipByUserId(member)).resolves.toMatchObject({
      stripe_subscription_id: duplicate.id,
    })
    expect(signal).not.toHaveBeenCalled()
  })
})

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
