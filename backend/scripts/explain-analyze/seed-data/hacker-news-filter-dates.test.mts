import { describe, expect, it } from 'vitest'
import { getTimeRangeLowerBoundDate } from '@modules/feed-query-builders/time-range'
import { hackerNewsFilterDates } from './hacker-news-filter-dates.mts'
import { resolveSeedAnchor } from './seed-anchor.mts'

const HOUR_MS = 60 * 60_000

function datesAt(now: Date) {
  const { dayAnchorMs } = resolveSeedAnchor(undefined, now)
  return { dayAnchorMs, ...hackerNewsFilterDates(now, dayAnchorMs) }
}

describe('hackerNewsFilterDates', () => {
  it('keeps the recent posts inside the 30-day window at every hour of four years', () => {
    const start = Date.UTC(2026, 11, 1)
    const hours = Array.from(
      { length: 4 * 366 * 24 },
      (_, hour) => new Date(start + hour * HOUR_MS),
    )

    const outside = hours.filter(now => {
      const { recent, decisionInstant } = datesAt(now)
      return recent < getTimeRangeLowerBoundDate('1m', decisionInstant)!
    })

    expect(outside.map(now => now.toISOString())).toEqual([])
  })

  it('holds the decision instant back on the 31st and leaves other days at the anchor', () => {
    const lastDay = datesAt(new Date('2026-12-31T16:30:00.000Z'))
    expect(lastDay.recent.toISOString()).toBe('2026-11-30T12:00:00.000Z')
    expect(lastDay.decisionInstant.toISOString()).toBe('2026-12-30T12:00:00.000Z')

    const dayBefore = datesAt(new Date('2026-12-31T15:59:59.999Z'))
    expect(dayBefore.decisionInstant.getTime()).toBe(dayBefore.dayAnchorMs)
  })

  it('dates RSS items on the anchor day, whatever the month end does to the posts', () => {
    const rssDate = (now: string) => datesAt(new Date(now)).rssPublishedAt.toISOString()

    expect(rssDate('2026-12-20T16:30:00.000Z')).toBe('2026-12-20T12:00:00.000Z')
    expect(rssDate('2026-12-31T16:30:00.000Z')).toBe('2026-12-31T12:00:00.000Z')
    expect(rssDate('2027-01-01T15:59:59.999Z')).toBe('2026-12-31T12:00:00.000Z')
    expect(rssDate('2027-01-01T16:30:00.000Z')).toBe('2027-01-01T12:00:00.000Z')
  })
})
