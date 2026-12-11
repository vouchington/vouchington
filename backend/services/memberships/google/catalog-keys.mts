import { getGooglePlayLineItemProduct } from './subscription-verifier.mts'
import type { GooglePlaySubscriptionV2 } from './types.mts'

export function getGooglePlayCatalogKeys(subscription: GooglePlaySubscriptionV2) {
  const candidateProductIds = new Set<string>()
  const deferredProductIds: string[] = []
  const exactProducts: {
    providerProductId: string
    basePlanId: string | null
    offerId: string | null
  }[] = []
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
  return { candidateProductIds: [...candidateProductIds], deferredProductIds, exactProducts }
}

function isCatalogKey(value: unknown): value is string {
  // A value PostgreSQL cannot store in a catalog key cannot match a mapping.
  return typeof value === 'string' && !value.includes('\u0000') && value.isWellFormed()
}
