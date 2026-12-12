import type { LandingPageAnalyticsAggregates } from './types.mts'

export function emptyLandingPageAnalytics(): LandingPageAnalyticsAggregates {
  return {
    total_visits: 0,
    total_clicks: 0,
    ctr: 0,
    unique_visitors: 0,
    item_clicks: [],
    daily_stats: [],
    utm_sources: [],
  }
}
