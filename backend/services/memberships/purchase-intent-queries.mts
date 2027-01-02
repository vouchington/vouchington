import { write, type QueryExecutor } from '@data-stores/psql'
import type { getMembershipProviderContext } from '@voucha/config/membership-providers'
import sql from 'sql-template-strings'
import type { MembershipPurchaseProvider, PurchaseIntentRow } from './purchase-intent-launches.mts'
import type { MembershipPlanSlug } from './types.mts'

export async function getPurchaseIntent(
  userId: string,
  idempotencyKey: string,
  admission?: { query: QueryExecutor },
) {
  const query = admission?.query ?? write
  const statement = !admission
    ? sql`/* getMembershipPurchaseIntent */`
    : sql`/* getConflictingPurchaseIntent */`
  // A replay takes precedence over a newer open intent in the same statement snapshot.
  const { rows } = await query<PurchaseIntentRow & { matches_key: boolean }>(
    statement.append(sql`
    SELECT (intent.idempotency_key = ${idempotencyKey}
      OR resume.idempotency_key IS NOT NULL) AS matches_key,
      intent.id, intent.user_id, intent.idempotency_key, intent.request_fingerprint, intent.membership_product_id,
      context.provider, context.environment, context.application_id, intent.provider_checkout_id,
      intent.provider_checkout_url, intent.launched_at, intent.failed_at, intent.failure_code,
      intent.expires_at, intent.expired_at,
      CASE WHEN context.provider = 'google_play' THEN intent.play_product_id ELSE mapping.provider_product_id END AS provider_product_id,
      CASE WHEN context.provider = 'google_play' THEN intent.play_base_plan_id ELSE mapping.base_plan_id END AS base_plan_id,
      CASE WHEN context.provider = 'google_play' THEN intent.play_offer_id ELSE mapping.offer_id END AS offer_id,
      intent.play_previous_product_id AS previous_product_id, intent.play_replacement_mode AS replacement_mode,
      mapping.sku_id, product.plan,
      product.retired_at IS NULL AND mapping.retired_at IS NULL AS on_sale
    FROM membership_purchase_intents intent
    LEFT JOIN membership_purchase_intent_resume_keys resume
      ON resume.membership_purchase_intent_id = intent.id AND resume.idempotency_key = ${idempotencyKey}
    INNER JOIN membership_provider_products mapping ON mapping.id = intent.membership_provider_product_id
    INNER JOIN membership_provider_contexts context ON context.id = intent.membership_provider_context_id
    INNER JOIN membership_products product ON product.id = intent.membership_product_id
    WHERE intent.user_id = ${userId} AND (
      intent.idempotency_key = ${idempotencyKey}
      OR resume.idempotency_key IS NOT NULL
      OR (${Boolean(admission)} AND intent.failed_at IS NULL AND intent.expired_at IS NULL
        AND intent.expires_at > CURRENT_TIMESTAMP))
    ORDER BY matches_key DESC, intent.id DESC
    LIMIT 1`),
  )
  return rows[0] ?? null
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
