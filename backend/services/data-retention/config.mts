import {
  AI_USAGE_RAW_RETENTION,
  MCP_CALL_AUDIT_RETENTION,
} from './operational-history-retention-windows.mts'
import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

/** DSA Art. 15/22/24 trusted-flagger history retention bounds in days. */
export const COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS = {
  minimum: 366,
  default: 1_095,
  maximum: 3_650,
} as const

/** The per-cleanup limits one retention run applies. Every cleanup in the run takes both. */
export type DataRetentionLimits = {
  batchSize: number
  maxBatches: number
}

const DATA_RETENTION_CONFIG_KEY = 'data-retention-config'

const NUMERIC_DEFAULTS = {
  follower_delivery_retention_days: 7,
  profile_share_retention_days: 365,
  pruned_send_note_retention_days: 90,
  batch_size: 500,
  ai_usage_raw_retention_days: AI_USAGE_RAW_RETENTION.default,
  ai_rerun_retention_days: 90,
  classifier_retention_days: 90,
  mcp_call_audit_retention_days: MCP_CALL_AUDIT_RETENTION.default,
  post_moderation_retention_days: 90,
  community_moderator_scan_page_size: 50,
  community_purge_batch_size: 25,
  topic_import_attempt_batch_size: 25,
  max_batches_per_run: 200,
  identity_attempt_retention_months: 84,
  deletion_proof_retention_months: 36,
  released_hold_retention_months: 36,
  post_proof_hold_retention_months: 84,
  moderation_batch_size: 25,
  moderation_max_batches_per_run: 4,
  stripe_left_billing_report_retention_days: 400,
  ses_bounce_retention_days: 90,
  ai_retention_page_size: 500,
  ai_retention_max_pages_per_run: 10,
  copyright_guest_capability_days: 90,
  copyright_unlinked_email_intake_days: 90,
  copyright_ai_run_days: 90,
  copyright_trusted_flagger_change_retention_days:
    COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.default,
  config_history_retained_revisions_per_key: 50,
  agent_prompt_history_retained_revisions_per_community: 200,
  long_window_lock_retry_limit: 3,
} satisfies Record<string, number>

export type DataRetentionConfig = Record<keyof typeof NUMERIC_DEFAULTS, number>

export const DATA_RETENTION_MAX_VALUES: DataRetentionConfig = {
  // Also floors the pruned note window, so it shares that window's maximum.
  follower_delivery_retention_days: 90,
  profile_share_retention_days: 730,
  // The privacy policy promises at most 90 days for a hidden notification's note.
  pruned_send_note_retention_days: 90,
  batch_size: 5_000,
  ai_usage_raw_retention_days: AI_USAGE_RAW_RETENTION.maximum,
  ai_rerun_retention_days: 365,
  classifier_retention_days: 365,
  mcp_call_audit_retention_days: MCP_CALL_AUDIT_RETENTION.maximum,
  post_moderation_retention_days: 365,
  community_moderator_scan_page_size: 250,
  community_purge_batch_size: 250,
  topic_import_attempt_batch_size: 250,
  max_batches_per_run: 2_000,
  identity_attempt_retention_months: 1200,
  deletion_proof_retention_months: 1200,
  released_hold_retention_months: 1200,
  post_proof_hold_retention_months: 1200,
  moderation_batch_size: 100,
  moderation_max_batches_per_run: 20,
  stripe_left_billing_report_retention_days: 3_650,
  ses_bounce_retention_days: 365,
  ai_retention_page_size: 500,
  ai_retention_max_pages_per_run: 10,
  copyright_guest_capability_days: 3_650,
  copyright_unlinked_email_intake_days: 3_650,
  copyright_ai_run_days: 3_650,
  copyright_trusted_flagger_change_retention_days:
    COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.maximum,
  config_history_retained_revisions_per_key: 500,
  agent_prompt_history_retained_revisions_per_community: 2_000,
  long_window_lock_retry_limit: 10,
}

const DATA_RETENTION_FIELD_TYPES = Object.fromEntries(
  Object.keys(NUMERIC_DEFAULTS).map(key => [key, 'number' as const]),
) as Record<keyof DataRetentionConfig, 'number'>

export const DEFAULT_DATA_RETENTION_CONFIG = { ...NUMERIC_DEFAULTS, athena_cleanup_enabled: false }

export const dataRetentionConfig = new DynamicConfig({
  key: DATA_RETENTION_CONFIG_KEY,
  fieldTypes: { ...DATA_RETENTION_FIELD_TYPES, athena_cleanup_enabled: 'boolean' },
  defaultFields: DEFAULT_DATA_RETENTION_CONFIG,
})

export function getDataRetentionLimits(): DataRetentionLimits {
  return {
    batchSize: readDataRetentionField('batch_size'),
    maxBatches: readDataRetentionField('max_batches_per_run'),
  }
}

export function getLegalRecordRetentionWindows() {
  return {
    identityAttemptMonths: Math.max(
      84,
      readDataRetentionField('identity_attempt_retention_months'),
    ),
    deletionProofMonths: Math.max(36, readDataRetentionField('deletion_proof_retention_months')),
    releasedHoldMonths: Math.max(36, readDataRetentionField('released_hold_retention_months')),
    postProofHoldMonths: readDataRetentionField('post_proof_hold_retention_months'),
  }
}

export function readDataRetentionField(field: keyof DataRetentionConfig): number {
  return getBoundedPositiveIntegerField(dataRetentionConfig, field, {
    defaultValue: DEFAULT_DATA_RETENTION_CONFIG[field],
    maxValue: DATA_RETENTION_MAX_VALUES[field],
  })
}

export function getTopicImportAttemptDeletionBatchSize(): number {
  return readDataRetentionField('topic_import_attempt_batch_size')
}

export function getClassifierRetentionDays(): number {
  return Math.max(90, readDataRetentionField('classifier_retention_days'))
}

export function getMcpCallAuditRetentionDays(): number {
  const { minimum, maximum } = MCP_CALL_AUDIT_RETENTION
  return Math.min(
    maximum,
    Math.max(minimum, readDataRetentionField('mcp_call_audit_retention_days')),
  )
}

export function getPostModerationRetentionDays(): number {
  return Math.max(90, readDataRetentionField('post_moderation_retention_days'))
}

export function getModerationRecordCleanupLimits(): DataRetentionLimits {
  return {
    batchSize: readDataRetentionField('moderation_batch_size'),
    maxBatches: readDataRetentionField('moderation_max_batches_per_run'),
  }
}

export function getSesBounceRetentionDays(): number {
  return readDataRetentionField('ses_bounce_retention_days')
}

export function getAIRetentionPageLimits(): DataRetentionLimits {
  return {
    batchSize: readDataRetentionField('ai_retention_page_size'),
    maxBatches: readDataRetentionField('ai_retention_max_pages_per_run'),
  }
}

export function getAiUsageRawRetentionDays(): number {
  return Math.max(
    AI_USAGE_RAW_RETENTION.minimum,
    readDataRetentionField('ai_usage_raw_retention_days'),
  )
}

export function getCopyrightTrustedFlaggerChangeRetentionDays(): number {
  return Math.max(
    COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.minimum,
    readDataRetentionField('copyright_trusted_flagger_change_retention_days'),
  )
}

export function getLongWindowLockRetryLimit(): number {
  return readDataRetentionField('long_window_lock_retry_limit')
}

// Keep redeliveries quiet through at least one annual billing cycle.
export function getStripeLeftBillingReportRetentionDays(): number {
  return Math.max(365, readDataRetentionField('stripe_left_billing_report_retention_days'))
}
