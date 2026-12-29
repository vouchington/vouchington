import { describe, expect, it } from 'vitest'
import {
  buildLandingPageAnalyticsSql,
  shapeLandingPageAnalyticsRows,
  type LandingPageAnalyticsRow,
} from './analytics-sql.mts'

describe('buildLandingPageAnalyticsSql', () => {
  const sql = buildLandingPageAnalyticsSql(20)

  it('uses Trino syntax: positional parameters, interval literals, no :: casts', () => {
    expect(sql.match(/\?/g)).toHaveLength(2)
    expect(sql).not.toMatch(/\$\d/)
    expect(sql).not.toContain('::')
    expect(sql).toContain("INTERVAL '365' DAY")
    expect(sql).toContain("INTERVAL '30' DAY")
    expect(sql).not.toContain(' days')
  })

  it('groups the event stream once and caps each ranked breakdown in SQL', () => {
    expect(sql).toContain('GROUP BY GROUPING SETS')
    expect(sql).toContain("(kind = 'utm' AND position_in_kind <= 20)")
    expect(sql).toContain("(kind = 'item' AND position_in_kind <= 1000)")
  })

  it('reads each event table once, bounded on the event_date partition column', () => {
    for (const table of ['web_page_view', 'web_click']) {
      expect(sql.split(table)).toHaveLength(2)
      expect(sql).toContain(`FROM ${table}
  WHERE page_kind = 'landing_page'
    AND page_id = ?
    AND event_date >= current_date - INTERVAL '365' DAY`)
    }
  })

  it('rejects a non-integer UTM limit instead of interpolating it', () => {
    expect(() => buildLandingPageAnalyticsSql(Number.NaN)).toThrow(/positive integer/)
    expect(() => buildLandingPageAnalyticsSql(1.5)).toThrow(/positive integer/)
    expect(() => buildLandingPageAnalyticsSql(0)).toThrow(/positive integer/)
  })
})

describe('shapeLandingPageAnalyticsRows', () => {
  const row = (partial: Partial<LandingPageAnalyticsRow>): LandingPageAnalyticsRow => ({
    kind: 'totals',
    label: null,
    day: null,
    visits: 0,
    clicks: 0,
    unique_visitors: 0,
    ...partial,
  })

  it('splits the combined rows into dashboard sections in display order', () => {
    const shaped = shapeLandingPageAnalyticsRows([
      row({ kind: 'daily', day: '2026-12-02', visits: 3, clicks: 1, unique_visitors: 2 }),
      row({ kind: 'utm', label: 'direct', visits: 2 }),
      row({ kind: 'item', label: 'item-a', clicks: 1 }),
      row({ kind: 'totals', visits: 10, clicks: 4, unique_visitors: 6 }),
      row({ kind: 'daily', day: '2026-12-01', visits: 7, clicks: 3, unique_visitors: 5 }),
      row({ kind: 'utm', label: 'twitter', visits: 5 }),
      row({ kind: 'item', label: 'item-b', clicks: 3 }),
    ])

    expect(shaped.totalVisits).toBe(10)
    expect(shaped.totalClicks).toBe(4)
    expect(shaped.uniqueVisitors).toBe(6)
    expect(shaped.dailyStats.map(d => d.date)).toEqual(['2026-12-01', '2026-12-02'])
    expect(shaped.utmSources).toEqual([
      { utm_source: 'twitter', visits: 5 },
      { utm_source: 'direct', visits: 2 },
    ])
    expect(shaped.itemClicks).toEqual([
      { item_id: 'item-b', click_count: 3 },
      { item_id: 'item-a', click_count: 1 },
    ])
  })

  it('treats a missing totals row as zeros', () => {
    expect(shapeLandingPageAnalyticsRows([])).toMatchObject({
      totalVisits: 0,
      totalClicks: 0,
      uniqueVisitors: 0,
    })
  })
})
