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
import {
  getLandingPageAnalyticsQueryDeadlineMs,
  isLandingPageAnalyticsAthenaEnabled,
} from './config.mts'
import { emptyLandingPageAnalytics } from './empty-analytics.mts'
import type {
  ComputedLandingPageAnalytics,
  LandingPageAnalyticsAggregates,
  LandingPageItemClickStats,
} from './types.mts'

async function readItemTypes(
  landingPageId: string,
  rawItemIds: string[],
): Promise<Map<string, string>> {
  // A click's target id is client-supplied text; only UUIDs can name a stored item.
  const itemIds = rawItemIds.filter(isUUID)
  if (itemIds.length === 0) return new Map()
  const { rows } = await read(sql`/* computeLandingPageAnalytics:itemTypes */
    SELECT id, item_type
    FROM user_landing_page_items
    WHERE landing_page_id = ${landingPageId} AND id = ANY(${itemIds}::uuid[])
  `)
  return new Map((rows as Array<{ id: string; item_type: string }>).map(r => [r.id, r.item_type]))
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
  const itemTypes = await readItemTypes(
    landingPageId,
    shaped.itemClicks.map(r => r.item_id),
  )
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
 * empty result, which is what analytics reads return there, so readers stop waiting. While
 * `athena_enabled` is off it returns `null` without querying Athena or writing the cache, so a job
 * queued before the flag was switched off cannot spend Athena scans.
 */
export async function refreshLandingPageAnalytics(
  landingPageId: string,
): Promise<ComputedLandingPageAnalytics | null> {
  if (!isLandingPageAnalyticsAthenaEnabled()) return null
  const aggregates =
    (await computeLandingPageAnalytics(landingPageId)) ?? emptyLandingPageAnalytics()
  const computed: ComputedLandingPageAnalytics = {
    ...aggregates,
    computed_at: new Date().toISOString(),
  }
  await writeCachedLandingPageAnalytics(landingPageId, computed)
  return computed
}
