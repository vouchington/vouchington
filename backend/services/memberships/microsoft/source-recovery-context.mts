import { getMicrosoftStoreRecoveryDays } from '../work-limits.mts'
import { decryptSecret } from '@modules/token-secrets'
import { recoveryLineageIdentity } from './recovery-recurrence.mts'
import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
export type MicrosoftStoreSourceRecoveryContext = {
  collectionsExpiresAt: Date
  purchaseExpiresAt: Date
  sourceId: string
  userId: string
  providerContextId: string
  environment: 'test' | 'production'
  applicationId: string
  publisherUserId: string
  providerProductId: string
  mappingSkuId: string | null
  providerLineageId: string
  encryptedCollectionsKey: Buffer
  collectionsKeyLookupSha256: string
  encryptedPurchaseKey: Buffer
  purchaseKeyLookupSha256: string
}

// Credentials can cover several lineages. Use this purchase's paid-through date,
// falling back to its terminal date only when an ended source has no expiry.
export function recoveryWindow() {
  return sql`
    AND EXISTS (SELECT 1 FROM users account WHERE account.id = source.user_id AND account.deleted_at IS NULL)
    AND (COALESCE(state.expires_at, state.expired_at, state.cancelled_at) IS NULL
      OR COALESCE(state.expires_at, state.expired_at, state.cancelled_at) >
        CURRENT_TIMESTAMP - ${getMicrosoftStoreRecoveryDays()}::INTEGER * INTERVAL '24 hours')`
}

export function recoveryEligibility() {
  return sql`
    AND credential.rejected_key_lookup_sha256 IS DISTINCT FROM credential.collections_key_lookup_sha256
    AND credential.rejected_key_lookup_sha256 IS DISTINCT FROM credential.purchase_key_lookup_sha256
    AND credential.collections_expires_at > CURRENT_TIMESTAMP
    AND credential.purchase_expires_at > CURRENT_TIMESTAMP`.append(recoveryWindow())
}

export async function getSourceContext(
  sourceId: string,
  query: QueryExecutor,
): Promise<MicrosoftStoreSourceRecoveryContext | null> {
  const { rows } = await query<MicrosoftStoreSourceRecoveryContext>(
    sql`/* getMicrosoftStoreSourceRecoveryContext */ SELECT source.id AS "sourceId", source.user_id AS "userId", context.id AS "providerContextId", context.environment, context.application_id AS "applicationId", lineage.provider_lineage_id AS "providerLineageId", credential.collections_expires_at AS "collectionsExpiresAt", credential.purchase_expires_at AS "purchaseExpiresAt", credential.publisher_user_id AS "publisherUserId", mapping.provider_product_id AS "providerProductId", mapping.sku_id AS "mappingSkuId", credential.encrypted_collections_key AS "encryptedCollectionsKey", credential.collections_key_lookup_sha256 AS "collectionsKeyLookupSha256", credential.encrypted_purchase_key AS "encryptedPurchaseKey", credential.purchase_key_lookup_sha256 AS "purchaseKeyLookupSha256" FROM membership_sources source INNER JOIN membership_source_states state ON state.membership_source_id = source.id INNER JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id INNER JOIN membership_microsoft_store_credentials credential ON credential.user_id = source.user_id AND credential.membership_provider_context_id = lineage.membership_provider_context_id INNER JOIN membership_provider_observations observation ON observation.id = state.membership_provider_observation_id INNER JOIN membership_provider_products mapping ON mapping.id = observation.membership_provider_product_id WHERE source.id = ${sourceId}::UUID AND source.source_kind = 'direct' AND source.user_id IS NOT NULL AND context.provider = 'microsoft_store'`.append(
      recoveryEligibility(),
    ),
  )
  return rows[0] ?? null
}

export function recoveryEvidence(context: MicrosoftStoreSourceRecoveryContext) {
  const lineage = recoveryLineageIdentity(context)
  const collectionsKey = decryptSecret(
    context.encryptedCollectionsKey.toString(),
    `membership-microsoft-store-collections:${context.collectionsKeyLookupSha256}`,
  )
  const purchaseKey = decryptSecret(
    context.encryptedPurchaseKey.toString(),
    `membership-microsoft-store-purchase:${context.purchaseKeyLookupSha256}`,
  )
  return {
    collections_store_id_key: collectionsKey,
    purchase_store_id_key: purchaseKey,
    publisher_user_id: context.publisherUserId,
    product_id: context.providerProductId,
    sku_id: context.mappingSkuId,
    recovery_source_id: context.sourceId,
    recovery_sku_id: lineage.skuId,
    recovery_recurrence_id: lineage.recurrenceId,
  }
}
