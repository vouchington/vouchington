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
