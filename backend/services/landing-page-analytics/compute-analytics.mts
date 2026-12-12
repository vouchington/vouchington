import { read } from '@data-stores/psql'
import { queryAthena } from '@data-stores/analytics'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { getLandingPageUtmSourcesLimit } from '@services/my/landing-pages/limits'
import { writeCachedLandingPageAnalytics } from './cache.mts'
import {
  buildLandingPageAnalyticsSql,
  shapeLandingPageAnalyticsRows,
  type LandingPageAnalyticsRow,
} from './analytics-sql.mts'
import { getLandingPageAnalyticsQueryDeadlineMs } from './config.mts'
import type {
  ComputedLandingPageAnalytics,
  LandingPageAnalyticsAggregates,
  LandingPageItemClickStats,
} from './types.mts'

async function readItemTypes(itemIds: string[]): Promise<Map<string, string>> {
  if (itemIds.length === 0) return new Map()
  const { rows } = await read(sql`/* computeLandingPageAnalytics:itemTypes */
    SELECT id, item_type
    FROM user_landing_page_items
    WHERE id = ANY(${itemIds}::uuid[])
  `)
  return new Map((rows as Array<{ id: string; item_type: string }>).map(r => [r.id, r.item_type]))
}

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

/**
 * Runs the Athena query for one page and shapes the aggregates. Returns `null` when Athena is not
 * configured for this task, so the caller decides what a missing backend means.
 */
export async function computeLandingPageAnalytics(
  landingPageId: string,
): Promise<LandingPageAnalyticsAggregates | null> {
  assert(isUUID(landingPageId), 422, 'Invalid landing page ID')

  const outcome = await queryAthena<LandingPageAnalyticsRow>(
    buildLandingPageAnalyticsSql(getLandingPageUtmSourcesLimit()),
    [landingPageId, landingPageId],
    { deadlineMs: getLandingPageAnalyticsQueryDeadlineMs() },
  )
  if (outcome.status === 'not_configured') return null

  const shaped = shapeLandingPageAnalyticsRows(outcome.rows)
  const itemTypes = await readItemTypes(shaped.itemClicks.map(r => r.item_id))
  const itemClicks: LandingPageItemClickStats[] = shaped.itemClicks.map(r => ({
    item_id: r.item_id,
    item_type: itemTypes.get(r.item_id) ?? 'unknown',
    click_count: r.click_count,
  }))

  return {
    total_visits: shaped.totalVisits,
    total_clicks: shaped.totalClicks,
    ctr: shaped.totalVisits > 0 ? shaped.totalClicks / shaped.totalVisits : 0,
    unique_visitors: shaped.uniqueVisitors,
    item_clicks: itemClicks,
    daily_stats: shaped.dailyStats,
    utm_sources: shaped.utmSources,
  }
}

/**
 * The worker job body: compute and cache. With no Athena configuration (local dev) it caches the
 * empty result, which is what analytics reads return there, so readers stop waiting.
 */
export async function refreshLandingPageAnalytics(
  landingPageId: string,
): Promise<ComputedLandingPageAnalytics> {
  const aggregates =
    (await computeLandingPageAnalytics(landingPageId)) ?? emptyLandingPageAnalytics()
  const computed: ComputedLandingPageAnalytics = {
    ...aggregates,
    computed_at: new Date().toISOString(),
  }
  await writeCachedLandingPageAnalytics(landingPageId, computed)
  return computed
}
