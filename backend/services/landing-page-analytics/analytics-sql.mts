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

/**
 * Athena engine v3 (Trino) SQL, one query for every section so a page costs one query round trip.
 * Every table read filters on the `event_date` partition column. Parameters are positional `?`:
 * page id (views), page id (clicks).
 *
 * Totals and per-item clicks cover the last LANDING_PAGE_ANALYTICS_TOTALS_WINDOW_DAYS days;
 * unique visitors, the daily series and the UTM breakdown cover the last
 * LANDING_PAGE_ANALYTICS_RECENT_WINDOW_DAYS days.
 */
/** Most per-item click rows one result carries; a page holds far fewer items. */
export const LANDING_PAGE_ANALYTICS_ITEM_CLICKS_LIMIT = 1000

export function buildLandingPageAnalyticsSql(utmSourcesLimit: number): string {
  assert(
    Number.isInteger(utmSourcesLimit) && utmSourcesLimit > 0,
    500,
    'utmSourcesLimit must be a positive integer',
  )
  const totalsWindow = `INTERVAL '${LANDING_PAGE_ANALYTICS_TOTALS_WINDOW_DAYS}' DAY`
  const recentWindow = `INTERVAL '${LANDING_PAGE_ANALYTICS_RECENT_WINDOW_DAYS}' DAY`
  return `
WITH views AS (
  SELECT event_date, session_id, utm_source
  FROM web_page_view
  WHERE page_kind = 'landing_page'
    AND page_id = ?
    AND event_date >= current_date - ${totalsWindow}
),
page_clicks AS (
  SELECT event_date, target_kind, target_id
  FROM web_click
  WHERE page_kind = 'landing_page'
    AND page_id = ?
    AND event_date >= current_date - ${totalsWindow}
),
daily_views AS (
  SELECT event_date, COUNT(*) AS visits, COUNT(DISTINCT session_id) AS unique_visitors
  FROM views
  WHERE event_date >= current_date - ${recentWindow}
  GROUP BY event_date
),
daily_clicks AS (
  SELECT event_date, COUNT(*) AS clicks
  FROM page_clicks
  WHERE event_date >= current_date - ${recentWindow}
  GROUP BY event_date
),
utm AS (
  SELECT COALESCE(NULLIF(utm_source, ''), 'direct') AS label, COUNT(*) AS visits
  FROM views
  WHERE event_date >= current_date - ${recentWindow}
  GROUP BY 1
  ORDER BY 2 DESC
  LIMIT ${utmSourcesLimit}
),
item_clicks AS (
  SELECT target_id AS label, COUNT(*) AS clicks
  FROM page_clicks
  WHERE target_kind = 'item' AND target_id IS NOT NULL
  GROUP BY target_id
  ORDER BY 2 DESC
  LIMIT ${LANDING_PAGE_ANALYTICS_ITEM_CLICKS_LIMIT}
)
SELECT
  'totals' AS kind,
  CAST(NULL AS varchar) AS label,
  CAST(NULL AS date) AS day,
  (SELECT COUNT(*) FROM views) AS visits,
  (SELECT COUNT(*) FROM page_clicks) AS clicks,
  (SELECT COUNT(DISTINCT session_id) FROM views
    WHERE event_date >= current_date - ${recentWindow}) AS unique_visitors
UNION ALL
SELECT
  'daily',
  CAST(NULL AS varchar),
  COALESCE(v.event_date, c.event_date),
  COALESCE(v.visits, 0),
  COALESCE(c.clicks, 0),
  COALESCE(v.unique_visitors, 0)
FROM daily_views v
FULL OUTER JOIN daily_clicks c ON v.event_date = c.event_date
UNION ALL
SELECT 'utm', label, CAST(NULL AS date), visits, 0, 0 FROM utm
UNION ALL
SELECT 'item', label, CAST(NULL AS date), 0, clicks, 0 FROM item_clicks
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
