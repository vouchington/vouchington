import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import * as stripeCustomers from '../../../modules/stripe/customers.mts'
import * as stripeSubscriptions from '../../../modules/stripe/subscriptions.mts'
import { createTestSku, createTestUser } from '@voucha/test-helpers'
import { makeStripeSubscriptionEvent } from './membership-sync-event.mts'
import { seedMembershipPurchaseIntentForRetention } from '@voucha/test-helpers/payment-operation-retention'
import { insertStripeEvent } from '../../../services/stripe/insert-event.mts'
import {
  confirmMembershipCheckout,
  ensureMembershipFromStripeSubscription,
} from '../../../services/stripe/membership-sync.mts'

export const livemode = false
export const startedAt = Math.floor(Date.now() / 1000) - 60
class MissingSubscriptionError extends Error {
  readonly code = 'resource_missing'
}

/** Two sessions stay payable after the first intent's window, so a member can pay both. */
export async function payTwoCheckouts() {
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
  vi.spyOn(stripeSubscriptions, 'getStripeSubscription').mockImplementation(async id => {
    const subscription = subscriptions.get(id)
    if (!subscription) throw new MissingSubscriptionError(`No such subscription: ${id}`)
    return structuredClone(subscription) as never
  })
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
      forget() {
        subscriptions.delete(id)
      },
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
