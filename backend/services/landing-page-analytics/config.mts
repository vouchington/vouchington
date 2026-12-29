import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

/**
 * Days of analytics the Athena queries scan. Totals and per-item clicks are bounded to this window
 * (landing-page click retention is 365 days) so no query reads an unbounded partition range.
 */
export const LANDING_PAGE_ANALYTICS_TOTALS_WINDOW_DAYS = 365
/** Days behind unique visitors, the daily series, and the UTM breakdown. */
export const LANDING_PAGE_ANALYTICS_RECENT_WINDOW_DAYS = 30

export const LANDING_PAGE_ANALYTICS_MAX_VALUES = {
  cache_ttl_seconds: 86_400,
  query_deadline_seconds: 240,
}

export const LANDING_PAGE_ANALYTICS_DEFAULT_CACHE_TTL_SECONDS = 900

const defaultFields = {
  athena_enabled: false,
  cache_ttl_seconds: LANDING_PAGE_ANALYTICS_DEFAULT_CACHE_TTL_SECONDS,
  query_deadline_seconds: 120,
}

export const landingPageAnalyticsConfig = new DynamicConfig({
  key: 'landing-page-analytics-config',
  fieldTypes: {
    athena_enabled: 'boolean',
    cache_ttl_seconds: 'number',
    query_deadline_seconds: 'number',
  },
  defaultFields,
})

/** Off by default: deployed reads keep returning zeros until operators enable the worker job. */
export function isLandingPageAnalyticsAthenaEnabled(): boolean {
  return landingPageAnalyticsConfig.getFields().athena_enabled === true
}

/** How long a computed result is served from Valkey before the next read recomputes it. */
export function getLandingPageAnalyticsCacheTtlSeconds(): number {
  return getBoundedPositiveIntegerField(landingPageAnalyticsConfig, 'cache_ttl_seconds', {
    defaultValue: defaultFields.cache_ttl_seconds,
    maxValue: LANDING_PAGE_ANALYTICS_MAX_VALUES.cache_ttl_seconds,
  })
}

/** Time the worker waits for Athena before it stops the query. */
export function getLandingPageAnalyticsQueryDeadlineMs(): number {
  return (
    getBoundedPositiveIntegerField(landingPageAnalyticsConfig, 'query_deadline_seconds', {
      defaultValue: defaultFields.query_deadline_seconds,
      maxValue: LANDING_PAGE_ANALYTICS_MAX_VALUES.query_deadline_seconds,
    }) * 1000
  )
}
