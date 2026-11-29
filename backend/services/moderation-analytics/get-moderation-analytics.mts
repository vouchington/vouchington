import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { getQueueVolume } from './moderation-analytics-queue-volume.mts'
import { getRuleViolations } from './moderation-analytics-rule-violations.mts'
import { getAutomodPerformance } from './moderation-analytics-automod-performance.mts'
import { getModeratorWorkload } from './moderation-analytics-workload.mts'
import { getAppeals, getNewUserFriction } from './moderation-analytics-appeals.mts'
import type {
  ModerationAnalytics,
  ModerationAnalyticsRange,
  ModerationAnalyticsScope,
} from './types.mts'

export async function getModerationAnalytics(
  range: ModerationAnalyticsRange,
  scope: ModerationAnalyticsScope,
): Promise<ModerationAnalytics> {
  const now = new Date()
  const periodStart = getRangeStart(range, now)
  const periodStartUuid = getMinUuidv7ForDate(periodStart)

  const [
    queueVolume,
    ruleViolations,
    automodPerformance,
    moderatorWorkload,
    appeals,
    newUserFriction,
  ] = await Promise.all([
    getQueueVolume(periodStartUuid, scope),
    getRuleViolations(periodStartUuid, scope),
    getAutomodPerformance(periodStartUuid, scope),
    getModeratorWorkload(periodStart, scope),
    getAppeals(periodStart, scope),
    getNewUserFriction(periodStartUuid, scope),
  ])

  return {
    range,
    period_start: periodStart.toISOString(),
    period_end: now.toISOString(),
    scope:
      scope.type === 'community'
        ? { type: 'community', community_id: scope.communityId }
        : { type: 'global' },
    queue_volume: queueVolume,
    rule_violations: ruleViolations,
    automod_performance: automodPerformance,
    moderator_workload: moderatorWorkload,
    appeals,
    new_user_friction: newUserFriction,
  }
}

export const MODERATION_ANALYTICS_RANGE_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  // The raw moderation sources have finite windows. "All" means the full
  // available analytics window, not an unbounded scan back to the epoch.
  all: 90,
} as const

function getRangeStart(range: ModerationAnalyticsRange, now: Date): Date {
  const d = new Date(now)
  if (range === 'today') {
    d.setUTCHours(0, 0, 0, 0)
    return d
  }
  d.setUTCDate(d.getUTCDate() - MODERATION_ANALYTICS_RANGE_DAYS[range])
  return d
}
