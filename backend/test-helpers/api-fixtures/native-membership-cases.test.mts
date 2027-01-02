import { describe, expect, it } from 'vitest'

import { nativeMembershipApiFixtureCases } from './native-membership-cases.mts'

describe('native membership fixtures', () => {
  it.each([
    {
      name: 'apple',
      id: 'native.memberships.verification.pending.default',
      evidence: { signed_transaction_info: 'fixture-signed-transaction' },
    },
    {
      name: 'google',
      id: 'native.memberships.verification.pending.google',
      evidence: { purchase_token: 'fixture-play-purchase-token' },
    },
    {
      name: 'microsoft',
      id: 'native.memberships.verification.pending.microsoft',
      evidence: {
        collections_store_id_key: 'fixture-collections-store-id-key',
        purchase_store_id_key: 'fixture-purchase-store-id-key',
        publisher_user_id: '00000000-0000-7000-8000-000000000001',
        product_id: '9NBLGGH4V0Q1',
        sku_id: '0010',
      },
    },
  ])('pairs $name evidence with the corresponding purchase launch', ({ name, id, evidence }) => {
    const intent = nativeMembershipApiFixtureCases.find(
      row => row.id === `native.memberships.purchase-intent.${name}.default`,
    )!.body as { purchase_intent: { id: string; provider: string } }
    const fixture = nativeMembershipApiFixtureCases.find(row => row.id === id)!
    const { provider, id: purchaseIntentId } = intent.purchase_intent
    expect(fixture).toMatchObject({
      method: 'POST',
      path: '/api/v1/membership-verifications',
      auth: 'fixture-user',
      status: 202,
      body: { verification: { provider, status: 'pending' } },
    })
    expect(fixture.requestBody).toEqual({
      provider,
      ...(name === 'apple' ? { application_id: 'ai.voucha.ios' } : {}),
      purchase_intent_id: purchaseIntentId,
      idempotency_key: expect.any(String),
      evidence,
    })
  })

  it.each([
    ['apple.default', 'default', 'ai.voucha.ios', 'voucha.plus.monthly', 'plus', 'monthly'],
    ['apple.macos', 'macos', 'ai.voucha.macos', 'voucha.macos.plus.monthly', 'plus', 'monthly'],
    ['google.default', 'default', 'ai.voucha.android', 'voucha.plus.monthly', 'plus', 'monthly'],
    ['microsoft.default', 'default', 'Voucha', '9NBLGGH4V0Q1', 'pro', 'yearly'],
  ])(
    'pairs %s with the same catalog product and provider',
    (name, catalog, app, storeId, plan, interval) => {
      const plans = nativeMembershipApiFixtureCases.find(
        row => row.id === `native.memberships.plans.${catalog}`,
      )!
      const intent = nativeMembershipApiFixtureCases.find(
        row => row.id === `native.memberships.purchase-intent.${name}`,
      )!
      const { product_id, provider } = intent.requestBody as {
        product_id: string
        provider: string
      }
      const keys =
        provider === 'google_play'
          ? { base_plan_id: 'monthly', offer_id: null }
          : provider === 'microsoft_store'
            ? { sku_id: '0010' }
            : {}
      expect(plans.body).toMatchObject({
        products: expect.arrayContaining([
          expect.objectContaining({
            id: product_id,
            plan,
            interval,
            providers: expect.arrayContaining([
              expect.objectContaining({
                provider,
                application_id: app,
                product_id: storeId,
                ...keys,
              }),
            ]),
          }),
        ]),
      })
      expect(intent.body).toMatchObject({
        purchase_intent: {
          product_id,
          provider,
          launch: { kind: provider, product_id: storeId, ...keys },
        },
      })
    },
  )

  it('keeps the macOS application context separate and binds its token to the intent', () => {
    const catalog = nativeMembershipApiFixtureCases.find(
      row => row.id === 'native.memberships.plans.macos',
    )!
    const plans = catalog.body as {
      products: { providers: { provider: string; application_id: string }[] }[]
    }
    const apple = plans.products
      .flatMap(product => product.providers)
      .filter(row => row.provider === 'apple_app_store')
    expect(apple.map(row => row.application_id)).toEqual(['ai.voucha.ios', 'ai.voucha.macos'])
    const intent = nativeMembershipApiFixtureCases.find(
      row => row.id === 'native.memberships.purchase-intent.apple.macos',
    )!
    const { purchase_intent } = intent.body as {
      purchase_intent: { id: string; launch: { app_account_token: string } }
    }
    expect(purchase_intent.launch.app_account_token).toBe(purchase_intent.id)
  })

  it('uses the Microsoft launch product and service ticket publisher', () => {
    const microsoft = nativeMembershipApiFixtureCases.find(
      row => row.id === 'native.memberships.verification.pending.microsoft',
    )!
    const intent = nativeMembershipApiFixtureCases.find(
      row => row.id === 'native.memberships.purchase-intent.microsoft.default',
    )!
    const tickets = nativeMembershipApiFixtureCases.find(
      row => row.id === 'native.memberships.microsoft.service-tickets.default',
    )!
    const { evidence } = microsoft.requestBody as { evidence: Record<string, string> }
    expect(intent.body).toMatchObject({
      purchase_intent: { launch: { product_id: evidence.product_id, sku_id: evidence.sku_id } },
    })
    expect(tickets.body).toMatchObject({
      service_tickets: { publisher_user_id: evidence.publisher_user_id },
    })
  })

  it('publishes provider-neutral membership contracts', () => {
    const plans = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.plans.default',
    )!
    const grant = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.grant.default',
    )!
    const revokeGrant = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.grant.delete.default',
    )!
    const currentMembership = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.me.default',
    )!
    const applePurchaseIntent = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.purchase-intent.apple.default',
    )!
    const verification = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.verification.pending.default',
    )!
    const microsoftTickets = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.microsoft.service-tickets.default',
    )!
    const verificationStatus = nativeMembershipApiFixtureCases.find(
      fixture => fixture.id === 'native.memberships.verification-status.pending.default',
    )!
    const terminalStatuses = nativeMembershipApiFixtureCases
      .filter(fixture => fixture.id.match(/verification-status\.(verified|conflict|rejected)/))
      .map(fixture => (fixture.body as { verification: { status: string } }).verification.status)

    expect(plans).toMatchObject({
      auth: 'none',
      consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
      method: 'GET',
      path: '/api/v1/memberships/plans',
      status: 200,
    })
    expect(plans.body).toMatchObject({
      products: expect.arrayContaining([
        expect.objectContaining({
          interval: 'monthly',
          plan: 'plus',
          providers: expect.arrayContaining([
            expect.objectContaining({ provider: 'apple_app_store', price: null }),
            expect.objectContaining({ provider: 'stripe' }),
          ]),
        }),
      ]),
    })
    expect(currentMembership).toMatchObject({
      auth: 'fixture-user',
      consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
      method: 'GET',
      path: '/api/v1/memberships/me',
      status: 200,
      body: {
        management: null,
        membership: null,
        pending: { financial_operations: [], grants: 0, switches: [], verifications: [] },
        sources: [],
      },
    })
    expect(applePurchaseIntent).toMatchObject({
      auth: 'fixture-user',
      method: 'POST',
      path: '/api/v1/membership-purchase-intents',
      requestBody: {
        idempotency_key: '00000000-0000-7000-8000-000000000803',
        product_id: '00000000-0000-7000-8000-000000000701',
        provider: 'apple_app_store',
      },
      status: 201,
      body: {
        purchase_intent: expect.objectContaining({
          launch: expect.objectContaining({ kind: 'apple_app_store' }),
        }),
      },
    })
    expect(verification).toMatchObject({
      auth: 'fixture-user',
      method: 'POST',
      path: '/api/v1/membership-verifications',
      status: 202,
      body: { verification: expect.objectContaining({ status: 'pending' }) },
    })
    expect(microsoftTickets).toMatchObject({
      auth: 'fixture-user',
      consumers: [],
      method: 'POST',
      body: {
        service_tickets: {
          collections_service_ticket: expect.any(String),
          purchase_service_ticket: expect.any(String),
          publisher_user_id: expect.any(String),
          expires_at: expect.any(String),
        },
      },
    })
    expect(verificationStatus).toMatchObject({
      auth: 'fixture-user',
      method: 'GET',
      path: '/api/v1/membership-verifications/00000000-0000-7000-8000-000000000807',
      status: 200,
    })
    expect(terminalStatuses).toEqual(['verified', 'conflict', 'rejected'])
    expect(grant).toMatchObject({
      auth: 'fixture-admin',
      consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
      method: 'POST',
      path: '/api/v1/membership-grants',
      requestBody: {
        user_id: '00000000-0000-7000-8000-000000000003',
        plan: 'plus',
        sku_id: '00000000-0000-7000-8000-000000000701',
        duration_days: 30,
      },
      status: 201,
    })
    expect(revokeGrant).toMatchObject({
      auth: 'fixture-admin',
      consumers: [],
      method: 'DELETE',
      path: '/api/v1/membership-grants/00000000-0000-7000-8000-000000000802',
      requestBody: { reason: 'Incorrect grant' },
      route: {
        routeTemplate: '/api/v1/membership-grants/:grantId',
        pathParams: { grantId: '00000000-0000-7000-8000-000000000802' },
      },
      status: 204,
    })

    const deferredIds = [
      'native.memberships.plans.macos',
      'native.memberships.purchase-intent.apple.macos',
      'native.memberships.me.lifecycle.default',
      'native.memberships.microsoft.service-tickets.default',
      'native.memberships.purchase-intent.apple.default',
      'native.memberships.purchase-intent.conflict.default',
      'native.memberships.purchase-intent.google.default',
      'native.memberships.purchase-intent.microsoft.default',
      'native.memberships.purchase-intent.stripe.default',
      'native.memberships.verification.pending.default',
      'native.memberships.verification.pending.google',
      'native.memberships.verification.pending.microsoft',
      'native.memberships.verification-status.conflict.default',
      'native.memberships.verification-status.pending.default',
      'native.memberships.verification-status.rejected.default',
      'native.memberships.verification-status.verified.default',
      'native.memberships.grant.delete.default',
    ]
    expect(
      Object.fromEntries(
        nativeMembershipApiFixtureCases
          .filter(fixture => deferredIds.includes(fixture.id))
          .map(fixture => [fixture.id, fixture.consumers]),
      ),
    ).toEqual(Object.fromEntries(deferredIds.map(id => [id, []])))
  })
})
