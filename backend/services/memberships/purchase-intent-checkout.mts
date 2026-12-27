import { write } from '@data-stores/psql'
import {
  closeMembershipCheckoutOperation,
  createMembershipCheckoutSessionOperation,
  getMembershipCheckoutStatusOperation,
} from '@modules/stripe/operations'
import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import sql from 'sql-template-strings'
import {
  MembershipPurchaseIneligibleError,
  toPurchaseIntent,
  type MembershipPurchaseIntent,
  type PurchaseIntentRow,
} from './purchase-intent-launches.mts'
import { getPurchaseIntent } from './purchase-intent-queries.mts'

export async function expireStripeMembershipPurchaseIntentForCheckout(options: {
  checkoutId: string
  environment: 'test' | 'production'
  applicationId: string
}): Promise<void> {
  await write(sql`/* expireStripeMembershipPurchaseIntentForCheckout */
    UPDATE membership_purchase_intents intent
    SET expired_at = CURRENT_TIMESTAMP
    FROM membership_provider_contexts context
    WHERE intent.provider_checkout_id = ${options.checkoutId}
      AND intent.membership_provider_context_id = context.id
      AND context.provider = 'stripe'
      AND context.environment = ${options.environment}
      AND context.application_id = ${options.applicationId}
      AND intent.launched_at IS NOT NULL
      AND intent.failed_at IS NULL
      AND intent.expired_at IS NULL
  `)
}

export async function launchPurchaseIntent(
  row: PurchaseIntentRow,
  email: string | undefined,
  replayed: boolean,
): Promise<MembershipPurchaseIntent> {
  if (row.provider === 'stripe') {
    const checkout = await createMembershipCheckoutSessionOperation({
      userId: row.user_id,
      ...(email ? { email } : {}),
      priceId: row.provider_product_id,
      purchaseIntentId: row.id,
      successUrl: `${SITEMAP_CONFIG.BASE_URL}/my/membership?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${SITEMAP_CONFIG.BASE_URL}/plans`,
      customerIdempotencyKey: `membership-intent:${row.id}:customer`,
      checkoutIdempotencyKey: `membership-intent:${row.id}:checkout`,
    })
    if (!checkout.url) throw new Error('Stripe did not return a Checkout URL')
    await write(sql`/* createMembershipPurchaseIntent.launchStripe */
      UPDATE membership_purchase_intents
      SET provider_checkout_id = ${checkout.id}, provider_checkout_url = ${checkout.url},
        launched_at = CURRENT_TIMESTAMP
      WHERE id = ${row.id} AND launched_at IS NULL AND failed_at IS NULL`)
  } else {
    await write(sql`/* createMembershipPurchaseIntent.launchNative */
      UPDATE membership_purchase_intents SET launched_at = CURRENT_TIMESTAMP
      WHERE id = ${row.id} AND launched_at IS NULL AND failed_at IS NULL`)
  }
  const launched = await getPurchaseIntent(row.user_id, row.idempotency_key)
  if (!launched?.launched_at) throw new Error('Membership purchase intent was not launched')
  return toPurchaseIntent(launched, replayed)
}

/**
 * Settles a new Stripe purchase start against the checkout the member already has open. The same
 * product continues that checkout. A different one closes it at Stripe first, so the member never
 * holds two payable checkouts. Returns null once the old checkout can no longer be paid and a new
 * one may start. Stripe is asked for the state, because a payment reaches it before it reaches us.
 */
export async function continueOrCloseOpenCheckout(
  open: PurchaseIntentRow,
  options: { sameProduct: boolean; mayReplace: boolean; email: string | undefined },
): Promise<MembershipPurchaseIntent | null> {
  const { sameProduct, mayReplace, email } = options
  if (!open.provider_checkout_id) {
    if (sameProduct) return launchPurchaseIntent(open, email, true)
  } else if (sameProduct || mayReplace) {
    const status = sameProduct
      ? await getMembershipCheckoutStatusOperation(open.provider_checkout_id)
      : await closeMembershipCheckoutOperation(open.provider_checkout_id)
    if (sameProduct && status === 'open') return toPurchaseIntent(open, true)
    if (status === 'expired') {
      await expireStripeMembershipPurchaseIntentForCheckout({
        checkoutId: open.provider_checkout_id,
        environment: open.environment,
        applicationId: open.application_id,
      })
      if (mayReplace) return null
    }
  }
  throw new MembershipPurchaseIneligibleError(null, open.expires_at)
}
