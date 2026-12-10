import { getRetentionCutoffDate } from './cleanup-options.mts'
import { getCopyrightTrustedFlaggerChangeRetentionDays } from './config.mts'
import type { HistoryKind } from './cleanup-histories-candidates.mts'
import { getReviewDisputeHistoryRetentionMonths } from './review-dispute-history-config.mts'

const MEMBERSHIP_HISTORY_RETENTION_YEARS = 7

export function historyCutoffFor(kind: HistoryKind, now: Date): Date {
  const fiscalYear = now.getUTCFullYear() - MEMBERSHIP_HISTORY_RETENTION_YEARS
  const fiscalCutoff = new Date(Date.UTC(fiscalYear, 0, 1))
  const trustedDays = getCopyrightTrustedFlaggerChangeRetentionDays()
  return (
    {
      dynamic_configuration_revisions: subtractUtcMonths(now, 12),
      fediverse_instance_integration_changes: subtractUtcMonths(now, 12),
      rss_feed_setting_changes: getRetentionCutoffDate(90, now),
      followed_user_import_requests: now,
      pending_user_import_requests: getRetentionCutoffDate(180, now),
      membership_changes: fiscalCutoff,
      review_dispute_lifecycle_changes: subtractUtcMonths(
        now,
        getReviewDisputeHistoryRetentionMonths(),
      ),
      membership_refund_attributions: fiscalCutoff,
      community_agent_prompt_revisions: now,
      copyright_trusted_flagger_changes: getRetentionCutoffDate(trustedDays, now),
    } satisfies Record<HistoryKind, Date>
  )[kind]
}

function subtractUtcMonths(now: Date, months: number): Date {
  const firstOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1))
  const daysInMonth = new Date(
    Date.UTC(firstOfMonth.getUTCFullYear(), firstOfMonth.getUTCMonth() + 1, 0),
  ).getUTCDate()
  firstOfMonth.setUTCDate(Math.min(now.getUTCDate(), daysInMonth))
  firstOfMonth.setUTCHours(
    now.getUTCHours(),
    now.getUTCMinutes(),
    now.getUTCSeconds(),
    now.getUTCMilliseconds(),
  )
  return firstOfMonth
}
