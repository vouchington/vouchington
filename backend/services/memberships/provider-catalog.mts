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
  const { rows } = await write<CatalogRow>(sql`/* getActiveMembershipCatalogFromPrimary */
    WITH selected_contexts AS MATERIALIZED (
      SELECT id, provider, environment, application_id
      FROM membership_provider_contexts
      WHERE (provider = 'stripe' AND environment = ${stripe!.environment}
          AND application_id = ${stripe!.applicationId})
        OR (provider = 'apple_app_store' AND environment = ${apple!.environment}
          AND application_id = ${apple!.applicationId})
        OR (provider = 'google_play' AND environment = ${google!.environment}
          AND application_id = ${google!.applicationId})
        OR (provider = 'microsoft_store' AND environment = ${microsoft!.environment}
          AND application_id = ${microsoft!.applicationId})
    )
    SELECT product.id, product.plan, product.billing_interval AS interval,
      selected.provider, selected.environment, selected.application_id,
      selected.provider_product_id, selected.base_plan_id, selected.offer_id, selected.sku_id,
      selected.price_minor_units, selected.currency_code
    FROM membership_products product
    LEFT JOIN (
      SELECT mapping.id AS mapping_id, mapping.membership_product_id,
        context.provider, context.environment, context.application_id,
        mapping.provider_product_id, mapping.base_plan_id, mapping.offer_id, mapping.sku_id,
        mapping.price_minor_units, mapping.currency_code
      FROM selected_contexts context
      INNER JOIN membership_provider_products mapping
        ON mapping.membership_provider_context_id = context.id
          AND mapping.retired_at IS NULL
      WHERE mapping.membership_provider_context_id = ANY(ARRAY(SELECT id FROM selected_contexts))
    ) selected ON selected.membership_product_id = product.id
    WHERE product.retired_at IS NULL
    ORDER BY product.plan, product.billing_interval, selected.provider, selected.application_id,
      selected.mapping_id DESC
    LIMIT ${4 * CATALOG_PROVIDERS.length * membershipAdditionalWorkMaxValues.active_provider_mappings}`)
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
  return [...products.values()]
}
