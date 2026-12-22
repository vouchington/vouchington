import { nativeLandingPageAnalyticsComputing } from './native-landing-data.mts'
import type { ApiFixtureCase } from './types.mts'

export const nativeLandingAnalyticsApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.landing-page-analytics.pending',
    pending: true,
    method: 'GET',
    path: '/api/v1/my/landing-pages/landing-page-1/analytics',
    route: {
      routeTemplate: '/api/v1/my/landing-pages/:pageId/analytics',
      pathParams: { pageId: 'landing-page-1' },
    },
    auth: 'fixture-user',
    status: 200,
    body: { analytics: nativeLandingPageAnalyticsComputing },
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/api/v1/my/landing-page-analytics.mts'],
  },
]
