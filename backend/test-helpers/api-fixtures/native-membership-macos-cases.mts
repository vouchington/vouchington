import { predecessorIssue } from './predecessor-issue.mts'
import { responseBody } from './static-response-bodies.mts'
import type { ApiFixtureCase } from './types.mts'

// A deployment selects one Apple application context. Keep this example separate
// so the default catalog still represents the iOS deployment.
const plans = responseBody('native.memberships.plans.default') as {
  products: { id: string; providers: { provider: string }[] }[]
}
const productId = '00000000-0000-7000-8000-000000000701'
const intentId = '00000000-0000-7000-8000-000000000826'
const storeId = 'voucha.macos.plus.monthly'

export const nativeMembershipMacosCases: ApiFixtureCase[] = [
  {
    id: 'native.memberships.plans.macos',
    method: 'GET',
    path: '/api/v1/memberships/plans',
    route: { routeTemplate: '/api/v1/memberships/plans' },
    auth: 'none',
    status: 200,
    body: {
      ...plans,
      products: plans.products.map(product => ({
        ...product,
        providers: product.providers.map(mapping =>
          product.id === productId && mapping.provider === 'apple_app_store'
            ? { ...mapping, application_id: 'ai.voucha.macos', product_id: storeId }
            : mapping,
        ),
      })),
    },
    consumers: [],
    migratedFrom: [predecessorIssue(7880)],
  },
  {
    id: 'native.memberships.purchase-intent.apple.macos',
    method: 'POST',
    path: '/api/v1/membership-purchase-intents',
    route: { routeTemplate: '/api/v1/membership-purchase-intents' },
    requestBody: {
      provider: 'apple_app_store',
      product_id: productId,
      idempotency_key: '00000000-0000-7000-8000-000000000827',
    },
    auth: 'fixture-user',
    status: 201,
    body: {
      purchase_intent: {
        id: intentId,
        provider: 'apple_app_store',
        product_id: productId,
        launch: { kind: 'apple_app_store', product_id: storeId, app_account_token: intentId },
        replayed: false,
      },
    },
    consumers: [],
    migratedFrom: [predecessorIssue(7880)],
  },
]
