import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import * as membershipProviders from '@voucha/config/membership-providers'
import {
  createRetiredTestSku,
  createTestNativeMembershipProviderProduct,
  createTestSku,
  observeTestPostgresQueryPools,
  retireTestMembershipProviderProduct,
} from '@voucha/test-helpers'
import { getActiveMembershipCatalogFromPrimary } from './provider-catalog.mts'

describe('membership provider catalog', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('requires each native provider application id in production', () => {
    vi.stubEnv('ENVIRONMENT', 'production')
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('APPLE_APP_STORE_APPLICATION_ID', undefined)

    expect(() => membershipProviders.getMembershipProviderContext('apple_app_store')).toThrow(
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

  it('excludes retired mappings and retired products with active mappings, preserves descending id order, and keeps unmapped products', async ({
    onTestFinished,
  }) => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('NODE_ENV', 'test')
    const isolatedStripeApp = `voucha-web-test-${randomUUID()}`
    const isolatedAppleApp = `ai.voucha.ios.test.${randomUUID()}`
    vi.stubEnv('APPLE_APP_STORE_APPLICATION_ID', isolatedAppleApp)
    vi.stubEnv('GOOGLE_PLAY_APPLICATION_ID', `ai.voucha.android.test.${randomUUID()}`)
    vi.stubEnv('MICROSOFT_STORE_APPLICATION_ID', `Voucha.test.${randomUUID()}`)
    const { getMembershipProviderContext } = membershipProviders
    const contextSpy = vi.spyOn(membershipProviders, 'getMembershipProviderContext')
    contextSpy.mockImplementation(provider => {
      const context = getMembershipProviderContext(provider)
      return provider === 'stripe' ? { ...context, applicationId: isolatedStripeApp } : context
    })
    onTestFinished(() => contextSpy.mockRestore())

    const plusMonthly = await createTestSku({
      plan: 'plus',
      interval: 'monthly',
      provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
      provider_application_id: isolatedStripeApp,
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
    const unmappedProduct = catalog.find(
      entry => entry.plan === 'pro' && entry.interval === 'yearly',
    )
    expect(unmappedProduct?.providers).toEqual([])
    const keys = catalog.map(entry => `${entry.plan}:${entry.interval}`)
    expect(keys).toEqual(
      expect.arrayContaining(['plus:monthly', 'plus:yearly', 'pro:monthly', 'pro:yearly']),
    )
    expect(catalog.some(entry => entry.id === retiredProduct.id)).toBe(false)
    expect(catalog.flatMap(entry => entry.providers).map(ref => ref.product_id)).not.toContain(
      retiredProductActiveAppleId,
    )

    const plusMonthlyEntry = catalog.find(entry => entry.id === plusMonthly.id)
    expect(plusMonthlyEntry?.providers).toContainEqual(
      expect.objectContaining({ provider: 'stripe', application_id: isolatedStripeApp }),
    )
    const appleIds = (plusMonthlyEntry?.providers ?? [])
      .filter(ref => ref.provider === 'apple_app_store')
      .map(ref => ref.product_id)
    expect(appleIds).toEqual([newerAppleId, olderAppleId])
    expect(appleIds).not.toContain(retiredAppleId)
  })

  it('uses test store environments in staging even when NODE_ENV is production', () => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('NODE_ENV', 'production')
    expect(membershipProviders.getMembershipProviderContext('google_play').environment).toBe('test')
    expect(membershipProviders.getMembershipProviderContext('microsoft_store').environment).toBe(
      'test',
    )
  })
})
