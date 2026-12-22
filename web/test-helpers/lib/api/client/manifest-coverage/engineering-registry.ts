import type { ManifestEndpoint } from './endpoint-registry'

const endpoint = (path: string): ManifestEndpoint => ({
  method: 'GET',
  path,
})

/* c8 ignore next -- manifest-coverage.test asserts these static fixture entries through the aggregate registry. */
export const engineeringEndpointRegistry: Record<string, ManifestEndpoint> = {
  'native.admin-ai-costs.default': {
    ...endpoint('/api/v1/admin/ai-costs'),
    query: { limit: '25' },
  },
  'native.admin-ai-costs.page-2': {
    ...endpoint('/api/v1/admin/ai-costs'),
    query: {
      after:
        'eyJ0b3RhbF9jb3N0X21pY3JvdW5pdHMiOiI5MDA3MTk5MjU0NzQwOTkzMTIzNDU2NzgiLCJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDEwMiJ9',
      limit: '25',
    },
  },
  'native.admin-ai-costs.empty': {
    ...endpoint('/api/v1/admin/ai-costs'),
    query: { limit: '25' },
  },
  'native.dynamic-config.update.saved-without-history': {
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/feature-flags',
    requestBody: { config: { fediverse: true }, expected: { fediverse: false } },
  },
  'native.dynamic-config.update.conflict': {
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/feature-flags',
    requestBody: { config: { fediverse: false }, expected: { fediverse: true } },
  },
  'native.dynamic-config.update.conflict-related-settings': {
    method: 'PATCH',
    path: '/api/v1/dynamic-config/namespaces/vote-weight-config',
    requestBody: {
      config: { threshold_30_days_ms: 1_296_000_000 },
      expected: { threshold_30_days_ms: 2_592_000_000 },
    },
  },
}
