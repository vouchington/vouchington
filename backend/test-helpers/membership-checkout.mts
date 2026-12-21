import { randomUUID } from 'node:crypto'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createTestSku } from './entities/memberships.mts'
import { seedMembershipPurchaseIntentForRetention } from './payment-operation-retention.mts'

export async function seedMembershipCheckout(userId: string) {
  const checkoutId = `cs_pw_${randomUUID()}`
  const sku = await createTestSku({
    plan: 'plus',
    interval: 'yearly',
    provider_environment: 'test',
    provider_application_id: 'voucha-web',
  })
  await seedMembershipPurchaseIntentForRetention(
    {
      applicationId: 'voucha-web',
      mappingId: sku.membership_provider_product_id,
      productId: sku.id,
      requestFingerprint: 'a'.repeat(64),
      userId,
    },
    new Date(),
    new Date(Date.now() + 30 * 60 * 1000),
    'launched',
    { checkoutId },
  )
  return checkoutId
}

// The Playwright browser and API run in separate processes. Only the launched
// intent is seeded. The return handler has to create the membership itself.
export async function paidMembershipCheckout(checkoutId: string) {
  if (!checkoutId.startsWith('cs_pw_')) throw new Error('Unexpected Checkout fixture')
  const {
    rows: [intent],
  } = await read<{
    id: string
    user_id: string
    provider_product_id: string
  }>(sql`/* paidMembershipCheckout */
    SELECT intent.id, intent.user_id, product.provider_product_id
    FROM membership_purchase_intents intent
    JOIN membership_provider_products product ON product.id = intent.membership_provider_product_id
    WHERE intent.provider_checkout_id = ${checkoutId}
  `)
  if (!intent) throw new Error('Missing launched Checkout fixture')
  const customer = { id: `cus_${intent.user_id}`, metadata: { userId: intent.user_id } }
  const metadata = { membership_purchase_intent_id: intent.id }
  const start = Math.floor(Date.now() / 1000)
  return {
    id: checkoutId,
    mode: 'subscription',
    payment_status: 'paid',
    livemode: false,
    customer,
    metadata,
    subscription: {
      id: `sub_${intent.id}`,
      customer: customer.id,
      metadata,
      status: 'active',
      livemode: false,
      cancel_at_period_end: false,
      current_period_start: start,
      current_period_end: start + 365 * 86400,
      items: {
        data: [{ price: { id: intent.provider_product_id, unit_amount: 500, currency: 'usd' } }],
      },
    },
  }
}
