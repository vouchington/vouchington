import { write } from '@data-stores/psql'
import type { Money } from '@ts-shared/money'
import { parsePostgresMoneyAmount } from '@vouchington/utils/money'
import { getMembershipProviderContext } from '@voucha/config/membership-providers'
import sql from 'sql-template-strings'
import type { MembershipBillingInterval, MembershipPlanSlug } from './types.mts'
import type { MembershipPurchaseProvider } from './purchase-intents.mts'
import { membershipAdditionalWorkMaxValues } from './work-limits.mts'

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
  // selected_mappings's LIMIT 800 caps materialized output, not reads: its Sort still reads every
  // active mapping in the selected contexts. The real read bound is Stripe's 50 per (context,
  // product); Apple, Google and Microsoft currently have no writer and no cap yet.
  // Provider order within each product relies on Append emitting active_products before
  // selected_mappings and on selected_mappings keeping its (provider, application_id, mapping.id
  // DESC) sort; avoiding an outer Sort keeps total Sort input at most 788 rows.
  const { rows } = await write<CatalogRow>(sql`/* getActiveMembershipCatalogFromPrimary */
    WITH active_products AS MATERIALIZED (
      SELECT id, plan, billing_interval
      FROM membership_products
      WHERE retired_at IS NULL
    ),
    selected_mappings AS MATERIALIZED (
      SELECT active_product.id, active_product.plan, active_product.billing_interval AS interval,
        context.provider, context.environment, context.application_id,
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
    SELECT id, plan, interval,
      provider, environment, application_id,
      provider_product_id, base_plan_id, offer_id, sku_id,
      price_minor_units, currency_code
    FROM selected_mappings`)
  const products = new Map<string, MembershipCatalogProduct>()
  for (const row of rows) {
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
  return [...products.values()].toSorted(
    (left, right) =>
      left.plan.localeCompare(right.plan) || left.interval.localeCompare(right.interval),
  )
}
