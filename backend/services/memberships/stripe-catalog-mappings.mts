import { type TransactionQuery, write } from '@data-stores/psql'
import createHttpError from 'http-errors'
import { getMembershipWorkLimit, getMembershipWorkLimits } from './work-limits.mts'
import sql from 'sql-template-strings'
import type { StripeCatalogContext } from './get-catalog.mts'

export async function publishStripeCatalogMapping({
  membershipProductId,
  providerProductId,
  skuId,
  amount,
  context,
  query,
}: {
  membershipProductId: string
  providerProductId: string
  skuId: string
  amount: number
  context: StripeCatalogContext
  query: TransactionQuery
}): Promise<void> {
  const existing = await findStripeCatalogMappings(providerProductId, skuId, context, query)
  for (const mapping of existing) {
    const reusesProviderPrice = mapping.provider_product_id === providerProductId
    const reusesCatalogKey = mapping.sku_id === skuId
    if (
      (reusesProviderPrice &&
        (!reusesCatalogKey || mapping.membership_product_id !== membershipProductId)) ||
      (reusesCatalogKey &&
        (mapping.membership_product_id !== membershipProductId ||
          Number(mapping.price_minor_units) !== amount ||
          mapping.currency_code !== 'usd'))
    )
      throw new Error(`Stripe catalog mapping ${skuId} conflicts with its canonical identity`)
  }
  const displacedIds = existing.flatMap(mapping =>
    mapping.sku_id === skuId &&
    mapping.retired_at === null &&
    mapping.provider_product_id !== providerProductId
      ? [mapping.id]
      : [],
  )
  if (displacedIds.length > 0) {
    await write(
      sql`/* publishStripeCatalogMapping: retire displaced sku */
        UPDATE membership_provider_products SET retired_at = CURRENT_TIMESTAMP
        WHERE id = ANY(${displacedIds}::uuid[])
          AND retired_at IS NULL
          AND sku_id = ${skuId}
          AND membership_product_id = ${membershipProductId}
          AND price_minor_units = ${amount}
          AND currency_code = 'usd'
          AND provider_product_id IS DISTINCT FROM ${providerProductId}`,
      { query },
    )
  }
  if (
    !existing.some(
      mapping => mapping.provider_product_id === providerProductId && mapping.sku_id === skuId,
    )
  ) {
    await assertStripeCatalogMappingCapacity(membershipProductId, context, query)
    await write(
      sql`/* publishStripeCatalogMapping: insert */
        INSERT INTO membership_provider_products (membership_product_id, membership_provider_context_id, provider_product_id, sku_id, price_minor_units, currency_code)
        VALUES (${membershipProductId}, fn_upsert_membership_provider_context_id('stripe', ${context.environment}, ${context.applicationId}), ${providerProductId}, ${skuId}, ${amount}, 'usd')
        ON CONFLICT (membership_provider_context_id, provider_product_id, base_plan_id, offer_id, sku_id) DO NOTHING`,
      { query },
    )
  }
  const mappings = await findStripeCatalogMappings(providerProductId, skuId, context, query)
  const exact = mappings.filter(
    mapping => mapping.provider_product_id === providerProductId && mapping.sku_id === skuId,
  )
  if (exact.length !== 1) throw new Error(`Stripe catalog mapping ${skuId} is ambiguous`)
  const mapping = exact[0]!
  if (mapping.retired_at !== null)
    await assertStripeCatalogMappingCapacity(membershipProductId, context, query)
  // Publishing refreshes selected active mappings too: an older failed attempt must not retire them.
  await write(
    sql`/* publishStripeCatalogMapping: publish */
      UPDATE membership_provider_products SET retired_at = NULL
      WHERE id = ${mapping.id}
        AND provider_product_id = ${providerProductId}
        AND sku_id = ${skuId}
        AND membership_product_id = ${membershipProductId}
        AND price_minor_units = ${amount}
        AND currency_code = 'usd'`,
    { query },
  )
}

async function findStripeCatalogMappings(
  providerProductId: string,
  skuId: string,
  context: StripeCatalogContext,
  query: TransactionQuery,
): Promise<StripeCatalogMapping[]> {
  const { batchSize } = getMembershipWorkLimits()
  const mappings: StripeCatalogMapping[] = []
  let afterId: string | null = null
  while (true) {
    const cursorId: string | null = afterId
    // oxlint-disable-next-line no-await-in-loop -- keyset page advances sequentially through matching Stripe catalog mappings
    const result: { rows: StripeCatalogMapping[] } = await write<StripeCatalogMapping>( // no-mistakes-disable-line query-reached-per-item: each capped page resumes after the last mapping ID so publication can reject conflicts with retired as well as active identities.
      sql`/* findStripeCatalogMappings */
          SELECT mapping.id, mapping.membership_product_id, mapping.provider_product_id,
            mapping.sku_id, mapping.price_minor_units, mapping.currency_code, mapping.retired_at
          FROM membership_provider_products mapping
          INNER JOIN membership_provider_contexts provider_context
            ON provider_context.id = mapping.membership_provider_context_id
          WHERE provider_context.provider = 'stripe'
            AND provider_context.environment = ${context.environment}
            AND provider_context.application_id = ${context.applicationId}
            AND (mapping.provider_product_id = ${providerProductId} OR mapping.sku_id = ${skuId})
            AND (${cursorId}::uuid IS NULL OR mapping.id > ${cursorId}::uuid)
          ORDER BY mapping.id ASC
          LIMIT ${batchSize}`,
      { query },
    )
    mappings.push(...result.rows)
    if (result.rows.length < batchSize) break
    afterId = result.rows.at(-1)!.id
  }
  return mappings
}

type StripeCatalogMapping = {
  id: string
  membership_product_id: string
  provider_product_id: string
  sku_id: string
  price_minor_units: string | null
  currency_code: string | null
  retired_at: Date | null
}

async function assertStripeCatalogMappingCapacity(
  membershipProductId: string,
  context: StripeCatalogContext,
  query: TransactionQuery,
): Promise<void> {
  const cap = getMembershipWorkLimit('active_provider_mappings')
  const { rows } = await query(sql`/* assertStripeCatalogMappingCapacity */
    SELECT mapping.id
    FROM membership_provider_products mapping
    INNER JOIN membership_provider_contexts provider_context
      ON provider_context.id = mapping.membership_provider_context_id
    WHERE mapping.membership_product_id = ${membershipProductId}
      AND mapping.retired_at IS NULL
      AND provider_context.provider = 'stripe'
      AND provider_context.environment = ${context.environment}
      AND provider_context.application_id = ${context.applicationId}
    LIMIT ${cap}`)
  if (rows.length >= cap)
    throw createHttpError(409, 'Active membership catalog mapping limit reached', {
      code: 'MEMBERSHIP_CATALOG_MAPPING_LIMIT_REACHED',
    })
}
