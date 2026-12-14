import { shiftUtcCalendarMonths } from '@modules/utils/calendar-months'
import { getRetentionCutoffDate } from './cleanup-options.mts'
import {
  REFERRAL_ATTRIBUTION_RETENTION_DAYS,
  REPORTING_SOURCE_RETENTION_DAYS,
} from './operational-history-retention-windows.mts'
import {
  getAiUsageRawRetentionDays,
  getMcpCallAuditRetentionDays,
  getCopyrightTrustedFlaggerChangeRetentionDays,
} from './config.mts'
import type { HistoryKind } from './cleanup-histories-candidates.mts'
import { getReviewDisputeHistoryRetentionMonths } from './review-dispute-history-config.mts'

const MEMBERSHIP_HISTORY_RETENTION_YEARS = 7

/** Long-window history sweeps that run on the monthly cadence with bounded in-run lock retries. */
export const MONTHLY_HISTORY_KINDS: readonly HistoryKind[] = [
  'membership_changes',
  'review_dispute_lifecycle_changes',
  'post_revisions',
  'topic_revisions',
  'post_clearance_changes',
  'community_post_review_changes',
  'membership_refund_attributions',
  'membership_lineage_bindings',
] as const

const MONTHLY_HISTORY_KIND_SET = new Set<HistoryKind>(MONTHLY_HISTORY_KINDS)

const REFERENCE_MONTH_HISTORY_KINDS = new Set<HistoryKind>([
  'membership_changes',
  'review_dispute_lifecycle_changes',
  'post_revisions',
  'topic_revisions',
  'post_clearance_changes',
  'community_post_review_changes',
])

export function isMonthlyHistoryKind(kind: HistoryKind): boolean {
  return MONTHLY_HISTORY_KIND_SET.has(kind)
}

export function getHistoryReferenceMonth(kind: HistoryKind, now: Date): string | null {
  return REFERENCE_MONTH_HISTORY_KINDS.has(kind) ? `${now.toISOString().slice(0, 7)}-01` : null
}

export function historyCutoffFor(kind: HistoryKind, now: Date): Date {
  const fiscalYear = now.getUTCFullYear() - MEMBERSHIP_HISTORY_RETENTION_YEARS
  const fiscalCutoff = new Date(Date.UTC(fiscalYear, 0, 1))
  const trustedDays = getCopyrightTrustedFlaggerChangeRetentionDays()
  // Referral ranking and signup retain the old month-end eligibility pending a policy decision.
  const referralMonth = getRetentionCutoffDate(REFERRAL_ATTRIBUTION_RETENTION_DAYS, now)
  referralMonth.setUTCDate(1)
  referralMonth.setUTCHours(0, 0, 0, 0)
  return (
    {
      dynamic_configuration_revisions: shiftUtcCalendarMonths(now, -12),
      fediverse_instance_integration_changes: shiftUtcCalendarMonths(now, -12),
      rss_feed_setting_changes: getRetentionCutoffDate(90, now),
      followed_user_import_requests: now,
      pending_user_import_requests: getRetentionCutoffDate(180, now),
      post_revisions: shiftUtcCalendarMonths(now, -72),
      topic_revisions: shiftUtcCalendarMonths(now, -12),
      post_clearance_changes: shiftUtcCalendarMonths(now, -72),
      community_post_review_changes: shiftUtcCalendarMonths(now, -72),
      ai_usage_records: getRetentionCutoffDate(getAiUsageRawRetentionDays(), now),
      mcp_call_audit_events: getRetentionCutoffDate(getMcpCallAuditRetentionDays(), now),
      reporting_source_day_events: getRetentionCutoffDate(REPORTING_SOURCE_RETENTION_DAYS, now),
      session_referral_attributions: referralMonth,
      membership_changes: fiscalCutoff,
      review_dispute_lifecycle_changes: shiftUtcCalendarMonths(
        now,
        -getReviewDisputeHistoryRetentionMonths(),
      ),
      membership_refund_attributions: fiscalCutoff,
      membership_lineage_bindings: fiscalCutoff,
      community_agent_prompt_revisions: now,
      copyright_trusted_flagger_changes: getRetentionCutoffDate(trustedDays, now),
    } satisfies Record<HistoryKind, Date>
  )[kind]
}
