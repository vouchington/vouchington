import { describe, expect, it } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS,
  DATA_RETENTION_MAX_VALUES,
  DEFAULT_DATA_RETENTION_CONFIG,
  dataRetentionConfig,
  getAIRetentionPageLimits,
  getAiUsageRawRetentionDays,
  getClassifierRetentionDays,
  getCopyrightTrustedFlaggerChangeRetentionDays,
  getDataRetentionLimits,
  getLongWindowLockRetryLimit,
  getMcpCallAuditRetentionDays,
  getSesBounceRetentionDays,
  getStripeLeftBillingReportRetentionDays,
  readDataRetentionField,
} from '../config.mts'
import {
  getFollowerDeliveryRetentionDays,
  getProfileShareRetentionDays,
  getPrunedSendNoteRetentionDays,
} from '../follower-retention-windows.mts'

describe('getDataRetentionLimits', () => {
  it('bounds the profile share history without shortening delivery retention', () => {
    expect(getProfileShareRetentionDays()).toBe(365)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { profile_share_retention_days: 1 })
    expect(getProfileShareRetentionDays()).toBe(7)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { profile_share_retention_days: 730 })
    expect(getProfileShareRetentionDays()).toBe(730)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { profile_share_retention_days: 731 })
    expect(getProfileShareRetentionDays()).toBe(365)
  })
  it('keeps a pruned send note for at least the delivery window', () => {
    expect(getPrunedSendNoteRetentionDays()).toBe(90)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { pruned_send_note_retention_days: 1 })
    expect(getPrunedSendNoteRetentionDays()).toBe(7)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      pruned_send_note_retention_days: 91,
    })
    expect(getPrunedSendNoteRetentionDays()).toBe(90)
  })

  it('floors the other follower windows at the configured delivery window', () => {
    expect(getFollowerDeliveryRetentionDays()).toBe(7)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      follower_delivery_retention_days: 45,
      profile_share_retention_days: 10,
      pruned_send_note_retention_days: 10,
    })
    expect(getFollowerDeliveryRetentionDays()).toBe(45)
    expect(getProfileShareRetentionDays()).toBe(45)
    expect(getPrunedSendNoteRetentionDays()).toBe(45)
    for (const outOfRange of [1, 91]) {
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        follower_delivery_retention_days: outOfRange,
      })
      expect(getFollowerDeliveryRetentionDays()).toBe(7)
    }
  })

  it('never shortens classifier retention below the owner window', () => {
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { classifier_retention_days: 1 })
    expect(getClassifierRetentionDays()).toBe(90)
  })

  it('clamps MCP call audit retention to the 90-333 day policy range', () => {
    expect(getMcpCallAuditRetentionDays()).toBe(333)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { mcp_call_audit_retention_days: 180 })
    expect(getMcpCallAuditRetentionDays()).toBe(180)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { mcp_call_audit_retention_days: 89 })
    expect(getMcpCallAuditRetentionDays()).toBe(90)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { mcp_call_audit_retention_days: 1 })
    expect(getMcpCallAuditRetentionDays()).toBe(90)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { mcp_call_audit_retention_days: 334 })
    expect(getMcpCallAuditRetentionDays()).toBe(333)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { mcp_call_audit_retention_days: 400 })
    expect(getMcpCallAuditRetentionDays()).toBe(333)
  })

  it('never shortens raw AI usage retention below the approved window', () => {
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { ai_usage_raw_retention_days: 1 })
    expect(getAiUsageRawRetentionDays()).toBe(180)
  })

  it('bounds trusted-flagger change retention to the 366-day floor and configured maximum', () => {
    expect(getCopyrightTrustedFlaggerChangeRetentionDays()).toBe(
      COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.default,
    )
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      copyright_trusted_flagger_change_retention_days: 1,
    })
    expect(getCopyrightTrustedFlaggerChangeRetentionDays()).toBe(
      COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.minimum,
    )
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      copyright_trusted_flagger_change_retention_days: 365,
    })
    expect(getCopyrightTrustedFlaggerChangeRetentionDays()).toBe(366)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      copyright_trusted_flagger_change_retention_days: 730,
    })
    expect(getCopyrightTrustedFlaggerChangeRetentionDays()).toBe(730)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      copyright_trusted_flagger_change_retention_days:
        COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.maximum + 1,
    })
    expect(getCopyrightTrustedFlaggerChangeRetentionDays()).toBe(
      COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.default,
    )
  })

  it('returns the production defaults when no override is stored', () => {
    expect(getDataRetentionLimits()).toEqual({
      batchSize: DEFAULT_DATA_RETENTION_CONFIG.batch_size,
      maxBatches: DEFAULT_DATA_RETENTION_CONFIG.max_batches_per_run,
    })
  })

  it('returns configured values, including the hard maximums', () => {
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      batch_size: 7,
      max_batches_per_run: 3,
    })
    expect(getDataRetentionLimits()).toEqual({ batchSize: 7, maxBatches: 3 })

    overrideDynamicConfigFieldsForTest(dataRetentionConfig, DATA_RETENTION_MAX_VALUES)
    expect(getDataRetentionLimits()).toEqual({
      batchSize: DATA_RETENTION_MAX_VALUES.batch_size,
      maxBatches: DATA_RETENTION_MAX_VALUES.max_batches_per_run,
    })
  })

  it.each([
    ['zero', 0],
    ['a negative value', -1],
    ['a non-integer', 2.5],
    ['a value above the maximum', DATA_RETENTION_MAX_VALUES.batch_size + 1],
  ])('falls back to the default for %s', (_name, invalid) => {
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      batch_size: invalid,
      max_batches_per_run: invalid,
    })

    expect(getDataRetentionLimits()).toEqual({
      batchSize: DEFAULT_DATA_RETENTION_CONFIG.batch_size,
      maxBatches: DEFAULT_DATA_RETENTION_CONFIG.max_batches_per_run,
    })
  })

  it('keeps every default finite, positive and within its hard maximum', () => {
    for (const field of [
      'batch_size',
      'ai_usage_raw_retention_days',
      'ai_rerun_retention_days',
      'classifier_retention_days',
      'copyright_trusted_flagger_change_retention_days',
      'mcp_call_audit_retention_days',
      'max_batches_per_run',
      'ses_bounce_retention_days',
      'stripe_left_billing_report_retention_days',
      'ai_retention_page_size',
      'ai_retention_max_pages_per_run',
      'long_window_lock_retry_limit',
    ] as const) {
      expect(Number.isInteger(DEFAULT_DATA_RETENTION_CONFIG[field])).toBe(true)
      expect(DEFAULT_DATA_RETENTION_CONFIG[field]).toBeGreaterThan(0)
      expect(DEFAULT_DATA_RETENTION_CONFIG[field]).toBeLessThanOrEqual(
        DATA_RETENTION_MAX_VALUES[field],
      )
    }
  })

  it('reads the bounded raw SES event window from DynamicConfig', () => {
    expect(getSesBounceRetentionDays()).toBe(
      DEFAULT_DATA_RETENTION_CONFIG.ses_bounce_retention_days,
    )
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { ses_bounce_retention_days: 30 })
    expect(getSesBounceRetentionDays()).toBe(30)
  })

  it('bounds persisted AI pages with the owning runtime config', () => {
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      ai_retention_page_size: 7,
      ai_retention_max_pages_per_run: 3,
    })
    expect(getAIRetentionPageLimits()).toEqual({ batchSize: 7, maxBatches: 3 })
  })

  it('bounds long-window lock contention retries from DynamicConfig', () => {
    expect(getLongWindowLockRetryLimit()).toBe(
      DEFAULT_DATA_RETENTION_CONFIG.long_window_lock_retry_limit,
    )
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { long_window_lock_retry_limit: 6 })
    expect(getLongWindowLockRetryLimit()).toBe(6)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      long_window_lock_retry_limit: DATA_RETENTION_MAX_VALUES.long_window_lock_retry_limit + 1,
    })
    expect(getLongWindowLockRetryLimit()).toBe(
      DEFAULT_DATA_RETENTION_CONFIG.long_window_lock_retry_limit,
    )
  })

  it('bounds durable AI rerun outcome retention to the configured window', () => {
    expect(readDataRetentionField('ai_rerun_retention_days')).toBe(90)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { ai_rerun_retention_days: 180 })
    expect(readDataRetentionField('ai_rerun_retention_days')).toBe(180)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { ai_rerun_retention_days: 366 })
    expect(readDataRetentionField('ai_rerun_retention_days')).toBe(90)
  })

  it('keeps Stripe reports for 400 days by default and at least one year', () => {
    expect(getStripeLeftBillingReportRetentionDays()).toBe(400)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      stripe_left_billing_report_retention_days: 1,
    })
    expect(getStripeLeftBillingReportRetentionDays()).toBe(365)
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      stripe_left_billing_report_retention_days: 500,
    })
    expect(getStripeLeftBillingReportRetentionDays()).toBe(500)
  })
})
