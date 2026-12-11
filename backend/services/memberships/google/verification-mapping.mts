import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { GooglePlayVerificationContext } from './context.mts'
import { getGooglePlayLineItemProduct } from './subscription-verifier.mts'
import type { GooglePlaySubscriptionV2 } from './types.mts'

type GooglePlayMapping = {
  membershipProductId: string
  membershipProviderProductId: string
  providerProductId: string
  basePlanId: string | null
  offerId: string | null
}

export async function getGooglePlayVerificationMapping(
  context: GooglePlayVerificationContext,
  subscription: GooglePlaySubscriptionV2,
  query: QueryExecutor,
): Promise<GooglePlayMapping | null> {
  const candidateProductIds = new Set<string>()
  const deferredProductIds: string[] = []
  const exactProducts: Pick<GooglePlayMapping, 'providerProductId' | 'basePlanId' | 'offerId'>[] =
    []
  for (const item of subscription.lineItems ?? []) {
    const deferredProductId = item.deferredItemReplacement?.productId
    if (isCatalogKey(deferredProductId)) {
      candidateProductIds.add(deferredProductId)
      deferredProductIds.push(deferredProductId)
    }
    const { providerProductId, basePlanId, offerId } = getGooglePlayLineItemProduct(item)
    if (
      isCatalogKey(providerProductId) &&
      (basePlanId === null || isCatalogKey(basePlanId)) &&
      (offerId === null || isCatalogKey(offerId))
    ) {
      candidateProductIds.add(providerProductId)
      exactProducts.push({ providerProductId, basePlanId, offerId })
    }
  }
  if (candidateProductIds.size === 0) return null

  // Exact matches win by mapping ID. Two deferred matches are enough to reject ambiguity.
  const {
    rows: [first, second],
  } = await query<GooglePlayMapping & { exact: boolean | null }>(
    sql`/* getGooglePlayVerificationMapping */
      SELECT mapping.id AS "membershipProviderProductId",
        mapping.membership_product_id AS "membershipProductId",
        mapping.provider_product_id AS "providerProductId",
        mapping.base_plan_id AS "basePlanId", mapping.offer_id AS "offerId", exact.matched AS exact
      FROM membership_provider_products mapping
      LEFT JOIN LATERAL (
        SELECT TRUE AS matched
        FROM jsonb_to_recordset(${JSON.stringify(exactProducts)}::jsonb)
          AS item("providerProductId" text, "basePlanId" text, "offerId" text)
        WHERE item."providerProductId" = mapping.provider_product_id
          AND item."basePlanId" IS NOT DISTINCT FROM mapping.base_plan_id
          AND item."offerId" IS NOT DISTINCT FROM mapping.offer_id
        LIMIT 1
      ) exact ON TRUE
      WHERE mapping.membership_provider_context_id = ${context.providerContextId}::uuid
        AND mapping.provider_product_id = ANY(${[...candidateProductIds]}::text[])
        AND (exact.matched IS TRUE OR mapping.provider_product_id = ANY(${deferredProductIds}::text[]))
        AND (${context.purchaseIntentId}::uuid IS NULL OR mapping.id = (
          SELECT membership_provider_product_id FROM membership_purchase_intents
          WHERE id = ${context.purchaseIntentId}::uuid AND user_id = ${context.userId}
            AND membership_provider_context_id = ${context.providerContextId}::uuid
        ))
      ORDER BY exact.matched DESC NULLS LAST, mapping.id ASC
      LIMIT 2`,
  )
  if (!first || (!first.exact && second)) return null
  const { exact: _exact, ...mapping } = first
  return mapping
}

function isCatalogKey(value: unknown): value is string {
  // A value PostgreSQL cannot store in a catalog key cannot match a mapping.
  return typeof value === 'string' && !value.includes('\u0000') && value.isWellFormed()
}
