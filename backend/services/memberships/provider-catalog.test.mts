import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import { getMembershipProviderContext } from '@voucha/config/membership-providers'
import {
  createRetiredTestSku,
  createTestNativeMembershipProviderProduct,
  createTestSku,
  observeTestPostgresQueryPools,
  retireTestMembershipProviderProduct,
} from '@voucha/test-helpers'
import { answerPostgresWritesForTest } from '@voucha/test-helpers/injected-failures'
import { getActiveMembershipCatalogFromPrimary } from './provider-catalog.mts'

describe('membership provider catalog', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('requires each native provider application id in production', () => {
    vi.stubEnv('ENVIRONMENT', 'production')
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('APPLE_APP_STORE_APPLICATION_ID', undefined)

    expect(() => getMembershipProviderContext('apple_app_store')).toThrow(
      'APPLE_APP_STORE_APPLICATION_ID is required in production',
    )
  })

  it('returns only active-context provider mappings and preserves native price absence', async () => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('NODE_ENV', 'test')
    const stripe = await createTestSku({
      provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
      provider_application_id: 'voucha-web',
      price_minor_units: 725,
      stripe_price_id: `price_catalog_${randomUUID()}`,
    })
    const appleProductId = `voucha.plus.monthly.${randomUUID()}`
    const inactiveGoogleProductId = `voucha.google.monthly.${randomUUID()}`
    await Promise.all([
      createTestNativeMembershipProviderProduct({
        membershipProductId: stripe.id,
        provider: 'apple_app_store',
        environment: 'test',
        applicationId: 'ai.voucha.ios',
        providerProductId: appleProductId,
      }),
      createTestNativeMembershipProviderProduct({
        membershipProductId: stripe.id,
        provider: 'google_play',
        environment: 'test',
        applicationId: `other-google-app-${randomUUID()}`,
        providerProductId: inactiveGoogleProductId,
      }),
    ])

    const catalog = await observeTestPostgresQueryPools(
      '/* getActiveMembershipCatalogFromPrimary */',
      getActiveMembershipCatalogFromPrimary,
    )
    expect(catalog.pools).toEqual(['write'])
    const product = catalog.result.find(candidate => candidate.id === stripe.id)

    expect(product).toMatchObject({ id: stripe.id, plan: stripe.plan, interval: stripe.interval })
    expect(product?.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: 'stripe',
          product_id: stripe.stripe_price_id,
          price: { amount: 725, currency: 'usd' },
        }),
        expect.objectContaining({
          provider: 'apple_app_store',
          product_id: appleProductId,
          price: null,
        }),
      ]),
    )
    expect(product?.providers.map(provider => provider.product_id)).not.toContain(
      inactiveGoogleProductId,
    )
  })

  it('returns products and providers in enum order even when the database returns rows out of order', async ({
    onTestFinished,
  }) => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    const plusMonthly = { id: 'plus-monthly', plan: 'plus', interval: 'monthly' }
    const unmapped = {
      mapping_id: null,
      provider: null,
      environment: null,
      application_id: null,
      provider_product_id: null,
      base_plan_id: null,
      offer_id: null,
      sku_id: null,
      price_minor_units: null,
      currency_code: null,
    }
    const mapping = (provider: string, sequence: number, productId: string) => ({
      ...unmapped,
      ...plusMonthly,
      provider,
      environment: 'test',
      application_id: 'voucha',
      mapping_id: `019e0000-0000-7000-8000-00000000000${sequence}`,
      provider_product_id: productId,
    })
    onTestFinished(
      answerPostgresWritesForTest('/* getActiveMembershipCatalogFromPrimary */', [
        [
          { ...unmapped, id: 'pro-yearly', plan: 'pro', interval: 'yearly' },
          mapping('microsoft_store', 5, 'microsoft'),
          mapping('apple_app_store', 1, 'apple-older'),
          { ...unmapped, id: 'plus-yearly', plan: 'plus', interval: 'yearly' },
          mapping('google_play', 4, 'google'),
          mapping('apple_app_store', 2, 'apple-newer'),
          { ...unmapped, id: 'pro-monthly', plan: 'pro', interval: 'monthly' },
          mapping('stripe', 3, 'stripe'),
          { ...unmapped, ...plusMonthly },
        ],
      ]),
    )

    const catalog = await getActiveMembershipCatalogFromPrimary()

    expect(catalog.map(product => product.id)).toEqual([
      'plus-monthly',
      'plus-yearly',
      'pro-monthly',
      'pro-yearly',
    ])
    expect(catalog[0]?.providers.map(provider => provider.product_id)).toEqual([
      'stripe',
      'apple-newer',
      'apple-older',
      'google',
      'microsoft',
    ])
  })

  it('excludes retired mappings and retired products with active mappings, preserves descending id order, and keeps unmapped products', async () => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('NODE_ENV', 'test')
    const isolatedAppleApp = `ai.voucha.ios.test.${randomUUID()}`
    vi.stubEnv('APPLE_APP_STORE_APPLICATION_ID', isolatedAppleApp)
    vi.stubEnv('GOOGLE_PLAY_APPLICATION_ID', `ai.voucha.android.test.${randomUUID()}`)
    vi.stubEnv('MICROSOFT_STORE_APPLICATION_ID', `Voucha.test.${randomUUID()}`)

    const plusMonthly = await createTestSku({
      plan: 'plus',
      interval: 'monthly',
      provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
      provider_application_id: 'voucha-web',
      stripe_price_id: `price_catalog_order_${randomUUID()}`,
    })
    const retiredProduct = await createRetiredTestSku({
      plan: 'plus',
      interval: 'monthly',
      provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
      provider_application_id: `retired-stripe-${randomUUID()}`,
    })
    const olderAppleId = `voucha.apple.older.${randomUUID()}`
    const newerAppleId = `voucha.apple.newer.${randomUUID()}`
    const retiredAppleId = `voucha.apple.retired.${randomUUID()}`
    const retiredProductActiveAppleId = `voucha.apple.retired-product.${randomUUID()}`

    await createTestNativeMembershipProviderProduct({
      membershipProductId: plusMonthly.id,
      provider: 'apple_app_store',
      environment: 'test',
      applicationId: isolatedAppleApp,
      providerProductId: olderAppleId,
    })
    const retired = await createTestNativeMembershipProviderProduct({
      membershipProductId: plusMonthly.id,
      provider: 'apple_app_store',
      environment: 'test',
      applicationId: isolatedAppleApp,
      providerProductId: retiredAppleId,
    })
    await retireTestMembershipProviderProduct(retired.id)
    await createTestNativeMembershipProviderProduct({
      membershipProductId: plusMonthly.id,
      provider: 'apple_app_store',
      environment: 'test',
      applicationId: isolatedAppleApp,
      providerProductId: newerAppleId,
    })
    await createTestNativeMembershipProviderProduct({
      membershipProductId: retiredProduct.id,
      provider: 'apple_app_store',
      environment: 'test',
      applicationId: isolatedAppleApp,
      providerProductId: retiredProductActiveAppleId,
    })

    const catalog = await getActiveMembershipCatalogFromPrimary()
    const keys = catalog.map(entry => `${entry.plan}:${entry.interval}`)
    expect(keys).toEqual(
      expect.arrayContaining(['plus:monthly', 'plus:yearly', 'pro:monthly', 'pro:yearly']),
    )
    expect(catalog.some(entry => entry.id === retiredProduct.id)).toBe(false)
    expect(catalog.flatMap(entry => entry.providers).map(ref => ref.product_id)).not.toContain(
      retiredProductActiveAppleId,
    )

    const plusMonthlyEntry = catalog.find(entry => entry.id === plusMonthly.id)
    const appleIds = (plusMonthlyEntry?.providers ?? [])
      .filter(ref => ref.provider === 'apple_app_store')
      .map(ref => ref.product_id)
    expect(appleIds).toEqual([newerAppleId, olderAppleId])
    expect(appleIds).not.toContain(retiredAppleId)
    const unmappedProduct = catalog.find(
      entry => entry.plan === 'pro' && entry.interval === 'yearly',
    )
    expect(unmappedProduct).toBeDefined()
    expect(unmappedProduct?.providers.filter(ref => ref.provider === 'apple_app_store')).toEqual([])
  })

  it('uses test store environments in staging even when NODE_ENV is production', () => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('NODE_ENV', 'production')
    expect(getMembershipProviderContext('google_play').environment).toBe('test')
    expect(getMembershipProviderContext('microsoft_store').environment).toBe('test')
  })
})
