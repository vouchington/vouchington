import { readGrowthRequestFacts } from '@services/reporting-daily-rollups/read-growth'
import type { GrowthMetrics, GrowthRange, InfrastructureMetrics } from './types.mts'
import { getUserGrowth } from './get-user-growth.mts'
import { getContentProduction } from './get-content-production.mts'
import { getEngagement } from './get-engagement.mts'
import { getNetworkEffects } from './get-network-effects.mts'
import { getRevenue } from './get-revenue.mts'

// Deprecated wire fallback for released native clients, which still decode `infrastructure`; the
// values match what deployed tasks already returned when analytics reads were empty.
const EMPTY_INFRASTRUCTURE: InfrastructureMetrics = {
  crawler_success_rate: null,
  queue_throughput: null,
  cache_hit_rate: null,
  ai_token_usage: null,
}

const GROWTH_METRICS_CACHE_TTL_MS = 10_000
const growthMetricsCache = new Map<
  GrowthRange,
  { expiresAt: number; promise: Promise<GrowthMetrics> }
>()

export function getGrowthMetrics(range: GrowthRange): Promise<GrowthMetrics> {
  const now = Date.now()
  const cached = growthMetricsCache.get(range)
  if (cached && cached.expiresAt > now) return cached.promise

  const promise = loadGrowthMetrics(range).catch((err: unknown) => {
    if (growthMetricsCache.get(range)?.promise === promise) growthMetricsCache.delete(range)
    throw err as Error
  })
  growthMetricsCache.set(range, { expiresAt: now + GROWTH_METRICS_CACHE_TTL_MS, promise })
  return promise
}

async function loadGrowthMetrics(range: GrowthRange): Promise<GrowthMetrics> {
  const now = new Date()
  const periodStart = getRangeStart(range, now)
  const facts = await readGrowthRequestFacts(periodStart, now)

  const [userGrowth, contentProduction, engagement, networkEffects, revenue] = await Promise.all([
    getUserGrowth(range, periodStart, facts),
    getContentProduction(range, periodStart, facts),
    getEngagement(range, periodStart, facts),
    getNetworkEffects(range, periodStart),
    getRevenue(range, periodStart),
  ])

  return {
    range,
    period_start: periodStart.toISOString(),
    period_end: now.toISOString(),
    user_growth: userGrowth,
    content_production: contentProduction,
    engagement,
    network_effects: networkEffects,
    revenue,
    infrastructure: EMPTY_INFRASTRUCTURE,
  }
}

function getRangeStart(range: GrowthRange, now: Date): Date {
  const d = new Date(now)
  switch (range) {
    case 'today': {
      d.setUTCHours(0, 0, 0, 0)
      return d
    }
    case '7d': {
      d.setUTCDate(d.getUTCDate() - 7)
      return d
    }
    case '30d': {
      d.setUTCDate(d.getUTCDate() - 30)
      return d
    }
    case '90d': {
      d.setUTCDate(d.getUTCDate() - 90)
      return d
    }
    case 'all': {
      return new Date(0)
    }
  }
}
