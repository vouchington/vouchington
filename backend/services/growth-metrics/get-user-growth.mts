import { growthSeries } from '@services/reporting-daily-rollups/series'
import {
  type GrowthRequestFacts,
  countGrowthDauMau,
  readGrowthDayCounts,
} from '@services/reporting-daily-rollups/read-growth'
import type { GrowthRange, UserGrowth } from './types.mts'

export async function getUserGrowth(
  _range: GrowthRange,
  periodStart: Date,
  facts?: GrowthRequestFacts,
): Promise<UserGrowth> {
  const now = new Date()
  const nowMs = now.getTime()
  const [days, allDays, { dau, mau }] = facts
    ? [facts.days, facts.allDays, facts]
    : await Promise.all([
        readGrowthDayCounts(periodStart, now, true, 'users'),
        readGrowthDayCounts(new Date(0), now, false, 'users'),
        countGrowthDauMau(new Date(nowMs - 86_400_000), new Date(nowMs - 30 * 86_400_000), now),
      ])
  return {
    total_users: allDays.reduce((sum, day) => sum + day.user_count, 0),
    new_users: days.reduce((sum, day) => sum + day.user_count, 0),
    dau,
    mau,
    dau_mau_ratio: mau > 0 ? dau / mau : 0,
    signups_over_time: growthSeries(days, day => day.user_count),
  }
}
