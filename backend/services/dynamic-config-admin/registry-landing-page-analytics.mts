import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import {
  LANDING_PAGE_ANALYTICS_MAX_VALUES,
  landingPageAnalyticsConfig,
} from '@services/landing-page-analytics/config'

export const landingPageAnalyticsRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'landing-page-analytics-config',
  label: 'Landing Page Analytics',
  description:
    'Worker-computed landing page analytics: the Athena path flag, the cache lifetime, and the query deadline.',
  config: landingPageAnalyticsConfig,
  access: { update_roles: ['developer'] },
  fields: {
    athena_enabled: {
      description:
        'Compute landing page analytics on a worker over Athena and serve the cached result. When off, analytics reads return zeros marked ready.',
    },
    cache_ttl_seconds: {
      description:
        'Seconds a computed analytics result is served from Valkey before it is recomputed.',
      integer: true,
      minValue: 1,
      maxValue: LANDING_PAGE_ANALYTICS_MAX_VALUES.cache_ttl_seconds,
    },
    query_deadline_seconds: {
      description: 'Seconds a worker waits for the Athena query before it stops the query.',
      integer: true,
      minValue: 1,
      maxValue: LANDING_PAGE_ANALYTICS_MAX_VALUES.query_deadline_seconds,
    },
  },
})
