import { write } from '@data-stores/psql'
import type { Money } from '@ts-shared/money'
import { parsePostgresMoneyAmount } from '@vouchington/utils/money'
import { getMembershipProviderContext } from '@voucha/config/membership-providers'
import sql from 'sql-template-strings'
import type { MembershipBillingInterval, MembershipPlanSlug } from './types.mts'
import type { MembershipPurchaseProvider } from './purchase-intents.mts'
import { membershipAdditionalWorkMaxValues } from './work-limits.mts'

// Match the PostgreSQL enum order in the membership lifecycle migration.
const CATALOG_PLAN_ORDER = { plus: 0, pro: 1 } satisfies Record<MembershipPlanSlug, number>
const CATALOG_INTERVAL_ORDER = { monthly: 0, yearly: 1 } satisfies Record<
  MembershipBillingInterval,
  number
>
const CATALOG_PROVIDERS = ['stripe', 'apple_app_store', 'google_play', 'microsoft_store'] as const

type MembershipCatalogProviderReference = {
  provider: MembershipPurchaseProvider
  environment: 'test' | 'production'
  application_id: string
  product_id: string
  base_plan_id: string | null
  offer_id: string | null
  sku_id: string | null
  price: Money | null
}

export type MembershipCatalogProduct = {
  id: string
  plan: MembershipPlanSlug
  interval: MembershipBillingInterval
  providers: MembershipCatalogProviderReference[]
}

type CatalogRow = {
  id: string
  plan: MembershipPlanSlug
  interval: MembershipBillingInterval
  mapping_id: string | null
  provider: MembershipPurchaseProvider | null
  environment: 'test' | 'production' | null
  application_id: string | null
  provider_product_id: string | null
  base_plan_id: string | null
  offer_id: string | null
  sku_id: string | null
  price_minor_units: string | null
  currency_code: string | null
}

export async function getActiveMembershipCatalogFromPrimary(): Promise<MembershipCatalogProduct[]> {
  const [stripe, apple, google, microsoft] = CATALOG_PROVIDERS.map(getMembershipProviderContext)
  const catalogRowLimit =
    4 * CATALOG_PROVIDERS.length * membershipAdditionalWorkMaxValues.active_provider_mappings
  // The LIMIT derived from active_provider_mappings caps materialized output. The Sort reads
  // every active mapping in the selected contexts. Stripe's per-context, per-product cap
  // bounds its reads. Native providers have no catalog writers.
  const { rows } = await write<CatalogRow>(sql`/* getActiveMembershipCatalogFromPrimary */
    WITH active_products AS MATERIALIZED (
      SELECT id, plan, billing_interval
      FROM membership_products
      WHERE retired_at IS NULL
    ),
    selected_mappings AS MATERIALIZED (
      SELECT active_product.id, active_product.plan, active_product.billing_interval AS interval,
        mapping.id AS mapping_id, context.provider, context.environment, context.application_id,
        mapping.provider_product_id, mapping.base_plan_id, mapping.offer_id, mapping.sku_id,
        mapping.price_minor_units, mapping.currency_code
      FROM membership_provider_contexts context
      INNER JOIN membership_provider_products mapping
        ON mapping.membership_provider_context_id = context.id
          AND mapping.retired_at IS NULL
      INNER JOIN active_products active_product
        ON active_product.id = mapping.membership_product_id
      WHERE (context.provider = 'stripe' AND context.environment = ${stripe!.environment}
          AND context.application_id = ${stripe!.applicationId})
        OR (context.provider = 'apple_app_store' AND context.environment = ${apple!.environment}
          AND context.application_id = ${apple!.applicationId})
        OR (context.provider = 'google_play' AND context.environment = ${google!.environment}
          AND context.application_id = ${google!.applicationId})
        OR (context.provider = 'microsoft_store' AND context.environment = ${microsoft!.environment}
          AND context.application_id = ${microsoft!.applicationId})
      ORDER BY active_product.plan, active_product.billing_interval, context.provider,
        context.application_id, mapping.id DESC
      LIMIT ${catalogRowLimit}
    )
    SELECT product.id, product.plan, product.billing_interval AS interval,
      NULL::UUID AS mapping_id,
      NULL::membership_provider_kinds AS provider,
      NULL::membership_provider_environments AS environment,
      NULL::TEXT AS application_id,
      NULL::TEXT AS provider_product_id,
      NULL::TEXT AS base_plan_id,
      NULL::TEXT AS offer_id,
      NULL::TEXT AS sku_id,
      NULL::BIGINT AS price_minor_units,
      NULL::currency_codes AS currency_code
    FROM active_products product
    UNION ALL
    SELECT id, plan, interval, mapping_id,
      provider, environment, application_id,
      provider_product_id, base_plan_id, offer_id, sku_id,
      price_minor_units, currency_code
    FROM selected_mappings`)
  const products = new Map<string, MembershipCatalogProduct>()
  const orderedRows = rows.toSorted((left, right) => {
    const leftProvider = left.provider === null ? -1 : CATALOG_PROVIDERS.indexOf(left.provider)
    const rightProvider = right.provider === null ? -1 : CATALOG_PROVIDERS.indexOf(right.provider)
    const enumOrder =
      CATALOG_PLAN_ORDER[left.plan] - CATALOG_PLAN_ORDER[right.plan] ||
      CATALOG_INTERVAL_ORDER[left.interval] - CATALOG_INTERVAL_ORDER[right.interval] ||
      leftProvider - rightProvider
    if (enumOrder !== 0 || left.mapping_id === right.mapping_id) return enumOrder
    return (left.mapping_id ?? '') < (right.mapping_id ?? '') ? 1 : -1
  })
  for (const row of orderedRows) {
    const product = products.get(row.id) ?? {
      id: row.id,
      plan: row.plan,
      interval: row.interval,
      providers: [],
    }
    if (
      row.provider === null ||
      row.environment === null ||
      row.application_id === null ||
      row.provider_product_id === null
    ) {
      products.set(row.id, product)
      continue
    }
    const hasPrice = row.price_minor_units !== null && row.currency_code !== null
    const reference: MembershipCatalogProviderReference = {
      provider: row.provider,
      environment: row.environment,
      application_id: row.application_id,
      product_id: row.provider_product_id,
      base_plan_id: row.base_plan_id,
      offer_id: row.offer_id,
      sku_id: row.sku_id,
      price: hasPrice
        ? {
            amount: parsePostgresMoneyAmount(row.price_minor_units as string),
            currency: row.currency_code as Money['currency'],
          }
        : null,
    }
    products.set(row.id, { ...product, providers: [...product.providers, reference] })
  }
  return [...products.values()]
}
