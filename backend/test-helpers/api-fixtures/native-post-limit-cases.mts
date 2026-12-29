import type { ApiFixtureCase } from './types.mts'

const request = {
  method: 'POST',
  path: '/api/v1/posts',
  route: { routeTemplate: '/api/v1/posts' },
  requestHeaders: { 'Idempotency-Key': '70000000-0000-7000-8000-000000005641' },
  requestBody: {
    post_type: 'discussion',
    title: 'Travel plans',
    markdown: 'Where should we go? #travel',
    is_anonymous: false,
  },
  auth: 'fixture-user',
  status: 429,
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  migratedFrom: ['backend/api/__tests__/error-handler.routes.test.mts'],
} satisfies Omit<ApiFixtureCase, 'id' | 'body'>

export const postLimitCases: ApiFixtureCase[] = [
  {
    ...request,
    id: 'native.posts.create.cooldown',
    backendResponseContractKey: 'POST:/api/v1/posts#posting-cooldown',
    body: {
      code: 'POSTING_COOLDOWN',
      message: 'Please wait before posting again.',
      retry_after_seconds: 420,
    },
  },
  {
    ...request,
    id: 'native.posts.create.quota',
    backendResponseContractKey: 'POST:/api/v1/posts#contribution-quota',
    body: {
      code: 'CONTRIBUTION_QUOTA_EXCEEDED',
      message: 'Contribution limit exceeded. Please try again later.',
      retry_after_seconds: 420,
      can_upgrade: true,
    },
  },
]
