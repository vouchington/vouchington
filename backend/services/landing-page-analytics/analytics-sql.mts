import assert from 'http-assert'
import {
  LANDING_PAGE_ANALYTICS_RECENT_WINDOW_DAYS,
  LANDING_PAGE_ANALYTICS_TOTALS_WINDOW_DAYS,
} from './config.mts'
import type { DailyStats, UtmSourceStats } from './types.mts'

/** One result row: `kind` selects which section of the dashboard the row belongs to. */
export type LandingPageAnalyticsRow = {
  kind: 'totals' | 'daily' | 'utm' | 'item'
  label: string | null
  day: string | null
  visits: number
  clicks: number
  unique_visitors: number
}

/** Most per-item click rows one result carries; a page holds far fewer items. */
export const LANDING_PAGE_ANALYTICS_ITEM_CLICKS_LIMIT = 1000

/**
 * Athena engine v3 (Trino) SQL, one query for every section so a page costs one query round trip.
 * Every table read filters on the `event_date` column, the day partition of the
 * tables that have one. Parameters are positional `?`:
 * page id (views), page id (clicks).
 *
 * Totals and per-item clicks cover the last LANDING_PAGE_ANALYTICS_TOTALS_WINDOW_DAYS days;
 * unique visitors, the daily series and the UTM breakdown cover the last
 * LANDING_PAGE_ANALYTICS_RECENT_WINDOW_DAYS days.
 */
export function buildLandingPageAnalyticsSql(utmSourcesLimit: number): string {
  assert(
    Number.isInteger(utmSourcesLimit) && utmSourcesLimit > 0,
    500,
    'utmSourcesLimit must be a positive integer',
  )
  const totalsWindow = `INTERVAL '${LANDING_PAGE_ANALYTICS_TOTALS_WINDOW_DAYS}' DAY`
  const recentWindow = `INTERVAL '${LANDING_PAGE_ANALYTICS_RECENT_WINDOW_DAYS}' DAY`
  // Trino inlines CTEs, so consume each once. Null keys exclude events from a breakdown.
  // Only the grand total has all three grouping bits set (7), even on empty input.
  return `
WITH events AS (
  SELECT
    true AS is_view,
    IF(event_date >= current_date - ${recentWindow}, event_date) AS day,
    IF(event_date >= current_date - ${recentWindow}, session_id) AS recent_session,
    IF(event_date >= current_date - ${recentWindow}, COALESCE(NULLIF(utm_source, ''), 'direct')) AS source,
    NULL AS item_id
  FROM web_page_view
  WHERE page_kind = 'landing_page'
    AND page_id = ?
    AND event_date >= current_date - ${totalsWindow}
  UNION ALL
  SELECT
    false,
    IF(event_date >= current_date - ${recentWindow}, event_date),
    NULL,
    NULL,
    IF(target_kind = 'item', target_id)
  FROM web_click
  WHERE page_kind = 'landing_page'
    AND page_id = ?
    AND event_date >= current_date - ${totalsWindow}
),
sections AS (
  SELECT
    CASE
      WHEN day IS NOT NULL THEN 'daily'
      WHEN source IS NOT NULL THEN 'utm'
      WHEN item_id IS NOT NULL THEN 'item'
      WHEN GROUPING(day, source, item_id) = 7 THEN 'totals'
    END AS kind,
    COALESCE(source, item_id) AS label,
    day,
    COUNT_IF(is_view) AS visits,
    COUNT_IF(NOT is_view) AS clicks,
    IF(source IS NULL, COUNT(DISTINCT recent_session), 0) AS unique_visitors
  FROM events
  GROUP BY GROUPING SETS ((), (day), (source), (item_id))
),
ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY kind ORDER BY visits + clicks DESC) AS position_in_kind
  FROM sections
  WHERE kind IS NOT NULL
)
SELECT kind, label, day, visits, clicks, unique_visitors
FROM ranked
WHERE kind IN ('totals', 'daily')
   OR (kind = 'utm' AND position_in_kind <= ${utmSourcesLimit})
   OR (kind = 'item' AND position_in_kind <= ${LANDING_PAGE_ANALYTICS_ITEM_CLICKS_LIMIT})
`
}

/** Shapes the combined result rows into the dashboard sections, without item types. */
export function shapeLandingPageAnalyticsRows(rows: LandingPageAnalyticsRow[]) {
  let totals: LandingPageAnalyticsRow | undefined
  const dailyStats: DailyStats[] = []
  const utmSources: UtmSourceStats[] = []
  const itemClicks: Array<{ item_id: string; click_count: number }> = []
  for (const row of rows) {
    if (row.kind === 'totals') totals = row
    else if (row.kind === 'daily' && row.day !== null) {
      dailyStats.push({
        date: row.day,
        visits: row.visits,
        clicks: row.clicks,
        unique_visitors: row.unique_visitors,
      })
    } else if (row.kind === 'utm' && row.label !== null) {
      utmSources.push({ utm_source: row.label, visits: row.visits })
    } else if (row.kind === 'item' && row.label !== null) {
      itemClicks.push({ item_id: row.label, click_count: row.clicks })
    }
  }

  return {
    totalVisits: totals?.visits ?? 0,
    totalClicks: totals?.clicks ?? 0,
    uniqueVisitors: totals?.unique_visitors ?? 0,
    dailyStats: dailyStats.toSorted((a, b) => a.date.localeCompare(b.date)),
    utmSources: utmSources.toSorted((a, b) => b.visits - a.visits),
    itemClicks: itemClicks.toSorted((a, b) => b.click_count - a.click_count),
  }
}
