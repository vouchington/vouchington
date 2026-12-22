import { voteWeightConflictCurrent } from './dynamic-config-data.mts'
import { responseBody } from './static-response-bodies.mts'
import type { ApiFixtureAuthMode, ApiFixtureCase } from './types.mts'

const nativeConsumers = ['web', 'swift-core', 'swift-ui', 'dotnet-core'] as const

function fixtureCase(
  fixture: Omit<ApiFixtureCase, 'auth' | 'body' | 'consumers'> & {
    auth?: ApiFixtureAuthMode
  },
): ApiFixtureCase {
  return {
    ...fixture,
    auth: fixture.auth ?? 'fixture-developer',
    consumers: [...nativeConsumers],
    body: responseBody(fixture.id),
  }
}

export const dynamicConfigApiFixtureCases: ApiFixtureCase[] = [
  fixtureCase({
    id: 'native.feature-flags.default',
    method: 'GET',
    path: '/api/v1/feature-flags',
    route: { routeTemplate: '/api/v1/feature-flags' },
    auth: 'none',
    status: 200,
    migratedFrom: ['backend/api/v1/feature-flags/feature-flags.mts'],
  }),
  fixtureCase({
    id: 'native.captcha-config.default',
    method: 'GET',
    path: '/api/v1/captcha-config',
    route: { routeTemplate: '/api/v1/captcha-config' },
    auth: 'none',
    status: 200,
    migratedFrom: ['backend/api/v1/captcha-config/captcha-config.mts'],
  }),
  fixtureCase({
    id: 'native.content-limits.default',
    method: 'GET',
    path: '/api/v1/content-limits',
    route: { routeTemplate: '/api/v1/content-limits' },
    auth: 'none',
    status: 200,
    migratedFrom: ['backend/api/v1/content-limits/content-limits.mts'],
  }),
  fixtureCase({
    id: 'native.hacker-news-config.default',
    method: 'GET',
    path: '/api/v1/hacker-news-config',
    route: { routeTemplate: '/api/v1/hacker-news-config' },
    auth: 'none',
    status: 200,
    migratedFrom: ['backend/api/v1/hacker-news-config/index.mts'],
  }),
  fixtureCase({
    id: 'native.dynamic-config.namespaces.developer',
    method: 'GET',
    path: '/api/v1/dynamic-config/namespaces',
    route: { routeTemplate: '/api/v1/dynamic-config/namespaces' },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
  fixtureCase({
    id: 'native.dynamic-config.namespace.typed',
    method: 'GET',
    path: '/api/v1/dynamic-config/namespaces/recaptcha-config',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'recaptcha-config' },
    },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
  fixtureCase({
    id: 'native.dynamic-config.namespace.string',
    method: 'GET',
    path: '/api/v1/dynamic-config/namespaces/app-attestation-config',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'app-attestation-config' },
    },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
  fixtureCase({
    id: 'native.dynamic-config.namespace.integer',
    method: 'GET',
    path: '/api/v1/dynamic-config/namespaces/post-content-limits-config',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'post-content-limits-config' },
    },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
  fixtureCase({
    id: 'native.dynamic-config.update.changed',
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/feature-flags',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'feature-flags' },
    },
    requestBody: { expected: { fediverse: false }, config: { fediverse: true } },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
  fixtureCase({
    id: 'native.dynamic-config.update.no-op',
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/feature-flags',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'feature-flags' },
    },
    requestBody: { expected: { fediverse: false }, config: { fediverse: false } },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
  {
    id: 'native.dynamic-config.update.conflict',
    auth: 'fixture-developer',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/feature-flags',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'feature-flags' },
    },
    requestBody: { config: { fediverse: false }, expected: { fediverse: true } },
    status: 409,
    backendResponseContractKey: 'PATCH:/api/v1/dynamic-config/namespaces/:namespace#conflict',
    body: {
      code: 'DYNAMIC_CONFIG_CONFLICT',
      message: 'Dynamic config changed during editing',
      current: { fediverse: false },
    },
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.test.mts'],
  },
  {
    id: 'native.dynamic-config.update.conflict-related-settings',
    auth: 'fixture-developer',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/vote-weight-config',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'vote-weight-config' },
    },
    requestBody: {
      config: { threshold_30_days_ms: 1_296_000_000 },
      expected: { threshold_30_days_ms: 2_592_000_000 },
    },
    status: 409,
    backendResponseContractKey: 'PATCH:/api/v1/dynamic-config/namespaces/:namespace#conflict',
    body: {
      code: 'DYNAMIC_CONFIG_CONFLICT',
      message: 'Dynamic config changed during editing',
      current: voteWeightConflictCurrent,
    },
    migratedFrom: ['backend/api/v1/dynamic-config/__tests__/dynamic-config.test.mts'],
  },
  {
    id: 'native.dynamic-config.update.saved-without-history',
    auth: 'fixture-developer',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/feature-flags',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace',
      pathParams: { namespace: 'feature-flags' },
    },
    requestBody: { config: { fediverse: true }, expected: { fediverse: false } },
    status: 500,
    backendResponseContractKey:
      'PATCH:/api/v1/dynamic-config/namespaces/:namespace#saved-without-history',
    body: {
      code: 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY',
      message: 'Setting saved without a history entry',
    },
    migratedFrom: ['backend/api/v1/dynamic-config/__tests__/dynamic-config.test.mts'],
  },
  fixtureCase({
    id: 'native.dynamic-config.history.default',
    method: 'GET',
    path: '/api/v1/dynamic-config/namespaces/feature-flags/history',
    route: {
      routeTemplate: '/api/v1/dynamic-config/namespaces/:namespace/history',
      pathParams: { namespace: 'feature-flags' },
    },
    status: 200,
    migratedFrom: ['backend/api/v1/dynamic-config/dynamic-config.mts'],
  }),
]
