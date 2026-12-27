import { write, type QueryExecutor } from '@data-stores/psql'
import type { getMembershipProviderContext } from '@voucha/config/membership-providers'
import sql from 'sql-template-strings'
import type { MembershipPurchaseProvider, PurchaseIntentRow } from './purchase-intent-launches.mts'
import type { MembershipPlanSlug } from './types.mts'

export async function getPurchaseIntent(
  userId: string,
  idempotencyKey: string,
  query: QueryExecutor = write,
) {
  const { rows } = await query<PurchaseIntentRow>(sql`/* getMembershipPurchaseIntent */
    SELECT intent.id, intent.user_id, intent.idempotency_key, intent.request_fingerprint, intent.membership_product_id,
      context.provider, context.environment, context.application_id, intent.provider_checkout_id,
      intent.provider_checkout_url, intent.launched_at, intent.failed_at, intent.failure_code,
      intent.expires_at, intent.expired_at,
      mapping.provider_product_id, mapping.base_plan_id, mapping.offer_id,
      mapping.sku_id, product.plan,
      product.retired_at IS NULL AND mapping.retired_at IS NULL AS on_sale
    FROM membership_purchase_intents intent
    INNER JOIN membership_provider_products mapping ON mapping.id = intent.membership_provider_product_id
    INNER JOIN membership_provider_contexts context ON context.id = intent.membership_provider_context_id
    INNER JOIN membership_products product ON product.id = intent.membership_product_id
    WHERE intent.user_id = ${userId} AND intent.idempotency_key = ${idempotencyKey}
    LIMIT 1`)
  return rows[0] ?? null
}

// An intent under the request's own idempotency key is a replay, never a conflict.
export async function getOtherOpenPurchaseIntent(
  options: { userId: string; idempotencyKey: string },
  query: QueryExecutor,
): Promise<PurchaseIntentRow | null> {
  const { rows } = await query<{
    idempotency_key: string
  }>(sql`/* getConflictingPurchaseIntent */
    SELECT idempotency_key FROM membership_purchase_intents
    WHERE user_id = ${options.userId} AND idempotency_key <> ${options.idempotencyKey}
      AND failed_at IS NULL AND expired_at IS NULL AND expires_at > CURRENT_TIMESTAMP
    ORDER BY expires_at DESC, id DESC
    LIMIT 1`)
  return rows[0] ? getPurchaseIntent(options.userId, rows[0].idempotency_key, query) : null
}

/** The plan of a product that is on sale through the provider, or null when it is not. */
export async function getPurchasableMembershipPlan(
  options: { provider: MembershipPurchaseProvider; productId: string },
  providerContext: ReturnType<typeof getMembershipProviderContext>,
  query: QueryExecutor,
): Promise<MembershipPlanSlug | null> {
  const { rows } = await query<{
    plan: MembershipPlanSlug
  }>(sql`/* getPurchasableMembershipPlan */
    SELECT product.plan
    FROM membership_products product
    INNER JOIN membership_provider_products mapping ON mapping.membership_product_id = product.id
    INNER JOIN membership_provider_contexts context
      ON context.id = mapping.membership_provider_context_id
    WHERE product.id = ${options.productId}
      AND product.retired_at IS NULL
      AND context.provider = ${options.provider}
      AND context.environment = ${providerContext.environment}
      AND context.application_id = ${providerContext.applicationId}
      AND mapping.retired_at IS NULL
    LIMIT 1`)
  return rows[0]?.plan ?? null
}
