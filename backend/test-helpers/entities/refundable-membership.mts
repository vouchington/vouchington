import { vi } from 'vitest'
import * as stripeInvoices from '@modules/stripe/invoices'
import { randomUUID } from 'node:crypto'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
export async function seedRefundableMembership() {
  const target = await createTestUser()
  const subscriptionId = `sub_refund_${randomUUID()}`
  await createTestMembership({
    user_id: target.id,
    stripe_subscription_id: subscriptionId,
    provider_application_id: 'voucha-web',
    provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
  })
  return {
    target,
    subscriptionId,
    chargeId: `ch_refund_${randomUUID()}`,
    invoiceId: `in_refund_${randomUUID()}`,
    refundId: `re_refund_${randomUUID()}`,
    idempotencyKey: randomUUID(),
  }
}

type RefundFixture = Awaited<ReturnType<typeof seedRefundableMembership>>

export function refundRequest(fixture: RefundFixture) {
  return {
    user_id: fixture.target.id,
    charge_id: fixture.chargeId,
    invoice_id: fixture.invoiceId,
    reason: 'requested',
    idempotency_key: fixture.idempotencyKey,
  }
}

export function mockInvoiceList(fixture: RefundFixture) {
  return vi.spyOn(stripeInvoices, 'listStripeSubscriptionInvoices').mockResolvedValue({
    data: [
      {
        status: 'paid',
        id: fixture.invoiceId,
        amount_paid: 1000,
        currency: 'usd',
        created: 1_700_000_000,
        description: null,
        payments: {
          data: [
            {
              amount_paid: 1000,
              payment: { type: 'charge', charge: fixture.chargeId },
            },
          ],
        },
      },
    ],
  } as never)
}

export function fakeStripeRefund(fixture: RefundFixture, status: 'pending' | 'succeeded') {
  return {
    id: fixture.refundId,
    charge: fixture.chargeId,
    payment_intent: null,
    amount: 1000,
    currency: 'usd',
    status,
  } as never
}
