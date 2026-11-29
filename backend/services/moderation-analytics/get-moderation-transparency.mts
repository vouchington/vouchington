import { GENERATED_FINITE_VALUES, type FiniteValue } from '@data-stores/psql/finite-values/index'
import { write } from '@data-stores/psql'
import {
  getCompleteDailyCohortCutoff,
  MODERATION_TRANSPARENCY_DAY_MS,
  rollUpReleasedModerationTransparencyByMonth,
  sanitizeModerationTransparency,
  type ModerationTransparencyBucket,
  type ModerationTransparencyMetric,
  type ModerationTransparencyRawBucket,
} from './sanitize-moderation-transparency.mts'
import type { ModerationAnalyticsRange } from './types.mts'
import {
  formatUtcDay,
  getTransparencyWindow,
  hasOlderCommunityTransparencyEvents,
  hasOlderGlobalTransparencyEvents,
} from './all-time-transparency-pages.mts'
import sql from 'sql-template-strings'

export type ModerationTransparency = {
  range: ModerationAnalyticsRange
  buckets: ModerationTransparencyBucket[]
  /** Present only when an all-time monthly page has older released data. */
  next_cursor?: string
}

function countTransparencyDays(periodStart: Date, periodEnd: Date): number {
  return (
    Math.floor((periodEnd.getTime() - periodStart.getTime()) / MODERATION_TRANSPARENCY_DAY_MS) + 1
  )
}

export async function getModerationTransparency(
  range: ModerationAnalyticsRange,
  now = new Date(),
  after?: string,
): Promise<ModerationTransparency> {
  const cutoff = getCompleteDailyCohortCutoff(now)
  const { periodStart, periodEnd, cursorScope } = getTransparencyWindow(range, cutoff, after)
  const periodStartDay = formatUtcDay(periodStart)
  const periodEndDay = formatUtcDay(periodEnd)
  // The rollup unique key allows one row per day, community scope, metric, and category.
  const rowLimit =
    countTransparencyDays(periodStart, periodEnd) *
    GENERATED_FINITE_VALUES.moderation_transparency_metrics.length *
    GENERATED_FINITE_VALUES.moderation_transparency_categories.length
  const { rows } = await write(sql`/* getModerationTransparency */
    SELECT day::text AS date, latest_occurred_at AS occurred_at, metric, category, count
    FROM moderation_transparency_released_daily_rollups
    WHERE community_id IS NULL
      AND day >= ${periodStartDay}::date AND day <= ${periodEndDay}::date
    ORDER BY day, metric, category
    LIMIT ${rowLimit}
  `)
  const rawBuckets = rows.map(row => {
    const bucket = row as {
      date: string
      occurred_at: Date
      metric: ModerationTransparencyMetric
      category: FiniteValue<'moderation_transparency_categories'>
      count: number
    }
    return {
      date: bucket.date,
      occurred_at: bucket.occurred_at,
      metric: bucket.metric,
      category: bucket.category,
      count: bucket.count,
    }
  }) satisfies ModerationTransparencyRawBucket[]

  const result: ModerationTransparency = {
    range,
    buckets:
      range === 'all'
        ? rollUpReleasedModerationTransparencyByMonth(rawBuckets, now)
        : sanitizeModerationTransparency(rawBuckets, now),
  }
  if (range === 'all' && (await hasOlderGlobalTransparencyEvents(periodStart, cutoff))) {
    result.next_cursor = cursorScope!.nextCursor
  }
  return result
}

/** Community-scoped automated moderation only. The returned projection deliberately carries no community scope. */
export async function getCommunityModerationTransparency(
  communityId: string,
  range: ModerationAnalyticsRange,
  now = new Date(),
  after?: string,
): Promise<ModerationTransparency> {
  const cutoff = getCompleteDailyCohortCutoff(now)
  const { periodStart, periodEnd, cursorScope } = getTransparencyWindow(
    range,
    cutoff,
    after,
    `moderation-transparency:community:${communityId}:month-desc`,
  )
  const periodStartDay = formatUtcDay(periodStart)
  const periodEndDay = formatUtcDay(periodEnd)
  const rowLimit =
    countTransparencyDays(periodStart, periodEnd) *
    GENERATED_FINITE_VALUES.moderation_transparency_categories.length
  const { rows } = await write(sql`/* getCommunityModerationTransparency */
    SELECT day::text AS date, latest_occurred_at AS occurred_at,
      metric, category, count
    FROM moderation_transparency_released_daily_rollups
    WHERE community_id = ${communityId}::uuid
      AND day >= ${periodStartDay}::date AND day <= ${periodEndDay}::date
      AND metric = 'automated_moderation'
    ORDER BY day
    LIMIT ${rowLimit}
  `)
  const rawBuckets = rows.map(row => {
    const bucket = row as {
      date: string
      occurred_at: Date
      category: FiniteValue<'moderation_transparency_categories'>
      count: number
    }
    return {
      date: bucket.date,
      occurred_at: bucket.occurred_at,
      metric: 'automated_moderation' as const,
      category: bucket.category,
      count: bucket.count,
    }
  }) satisfies ModerationTransparencyRawBucket[]
  const result: ModerationTransparency = {
    range,
    buckets:
      range === 'all'
        ? rollUpReleasedModerationTransparencyByMonth(rawBuckets, now)
        : sanitizeModerationTransparency(rawBuckets, now),
  }
  if (
    range === 'all' &&
    (await hasOlderCommunityTransparencyEvents(communityId, periodStart, cutoff))
  ) {
    result.next_cursor = cursorScope!.nextCursor
  }
  return result
}
