import { MODERATION_REPORT_DETAIL_SCENARIO_IDS } from './moderation-report-detail-scenario-ids.mts'
import { RELATION_READ_BATCH_SCENARIO_IDS } from './relation-read-batch-scenario-ids.mts'

export const CRAWL_DISPATCH_SCENARIO_IDS = [
  'dispatch-hostname-url-selectivity',
  'dispatch-hostname-url-failing-selectivity',
  'dispatch-tier1-url-selectivity',
  'dispatch-tier1-url-failing-selectivity',
  'dispatch-tier2-url-selectivity',
  'dispatch-tier2-url-failing-selectivity',
] as const

export const UPLOADS_REPORTS_SCENARIO_IDS: readonly string[] = [
  ...MODERATION_REPORT_DETAIL_SCENARIO_IDS,
  'mcp-admission-user',
  'upload-cleanup-staged-upper',
  'upload-cleanup-staged-first',
  'upload-cleanup-staged-forward',
  'upload-cleanup-recovery-upper',
  'upload-cleanup-recovery-first',
  'upload-cleanup-recovery-forward',
  'upload-cleanup-abandonment-upper',
  'upload-cleanup-abandonment-first',
  'upload-cleanup-abandonment-forward',
  'image-storage-live-use-by-hash',
  'upload-cleanup-retired-storage-page',
  'flagged-image-hash-page',
  'hash-quarantine-state',
  'flagged-hash-deletion-pending-page',
  ...CRAWL_DISPATCH_SCENARIO_IDS,
  'dispatch-referral-crawl-due-selectivity',
  'dispatch-referral-unfurl-due-selectivity',
  'dispatch-referral-crawl-due-page',
  'dispatch-referral-unfurl-due-page',
  'feed-posts-batch-at-cap',
  ...RELATION_READ_BATCH_SCENARIO_IDS,
  'relatable-post-access-batch',
  'report-judgement-contexts-batch',
  'moderation-exposure-state-at-cap',
  'rss-feed-state-changes',
]
