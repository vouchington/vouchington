import { moderatorEvalsEnabled } from './moderator-evals-config.mts'
import { DynamicConfig } from '@data-stores/valkey'
import { getPaginationLimits } from '@services/pagination'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const evalLimits = {
  pilots_per_case: { defaultValue: 1, maxValue: 10 },
  full_runs_per_community: { defaultValue: 1, maxValue: 10 },
  max_arms: { defaultValue: 4, maxValue: 10 },
  max_attempts: { defaultValue: 10, maxValue: 30 },
  max_cases: { defaultValue: 100, maxValue: 1_000 },
  receipt_retention_days: { defaultValue: 10, maxValue: 14 },
  // A pilot makes one request. Reserve at least eight minutes for checkpointing and publication.
  pilot_timeout_seconds: { defaultValue: 45, maxValue: 120 },
  // Eight 30-second Decisions calls leave six minutes for local work in a ten-minute claim.
  decisions_page_size: { defaultValue: 8, maxValue: 8 },
  job_retention_days: { defaultValue: 7, maxValue: 7 },
  retirement_set_page_size: { defaultValue: 25, maxValue: 100 },
  retirement_child_page_size: { defaultValue: 500, maxValue: 1_000 },
  expiry_batch_size: { defaultValue: 100, maxValue: 1000 },
  runs_per_set: { defaultValue: 100, maxValue: 1_000 },
}

// Server-only gates. The eval owners retire each gate after its rollout stabilizes.
export const evalConfig = new DynamicConfig({
  key: 'evals',
  fieldTypes: {
    global_enabled: 'boolean',
    pilots_per_case: 'number',
    full_runs_per_community: 'number',
    max_arms: 'number',
    max_attempts: 'number',
    max_cases: 'number',
    receipt_retention_days: 'number',
    pilot_timeout_seconds: 'number',
    decisions_page_size: 'number',
    job_retention_days: 'number',
    retirement_set_page_size: 'number',
    retirement_child_page_size: 'number',
    expiry_batch_size: 'number',
    runs_per_set: 'number',
  },
  defaultFields: {
    global_enabled: true,
    pilots_per_case: evalLimits.pilots_per_case.defaultValue,
    full_runs_per_community: evalLimits.full_runs_per_community.defaultValue,
    max_arms: evalLimits.max_arms.defaultValue,
    max_attempts: evalLimits.max_attempts.defaultValue,
    max_cases: evalLimits.max_cases.defaultValue,
    receipt_retention_days: evalLimits.receipt_retention_days.defaultValue,
    pilot_timeout_seconds: evalLimits.pilot_timeout_seconds.defaultValue,
    decisions_page_size: evalLimits.decisions_page_size.defaultValue,
    job_retention_days: evalLimits.job_retention_days.defaultValue,
    retirement_set_page_size: evalLimits.retirement_set_page_size.defaultValue,
    retirement_child_page_size: evalLimits.retirement_child_page_size.defaultValue,
    expiry_batch_size: evalLimits.expiry_batch_size.defaultValue,
    runs_per_set: evalLimits.runs_per_set.defaultValue,
  },
})

export function getEvalConfig() {
  const pagination = getPaginationLimits()
  return {
    globalEnabled: evalConfig.fields.get('global_enabled') === true,
    moderatorEnabled: moderatorEvalsEnabled(),
    pilotsPerCase: getBoundedPositiveIntegerField(
      evalConfig,
      'pilots_per_case',
      evalLimits.pilots_per_case,
    ),
    fullRunsPerCommunity: getBoundedPositiveIntegerField(
      evalConfig,
      'full_runs_per_community',
      evalLimits.full_runs_per_community,
    ),
    maxArms: getBoundedPositiveIntegerField(evalConfig, 'max_arms', evalLimits.max_arms),
    maxAttempts: getBoundedPositiveIntegerField(
      evalConfig,
      'max_attempts',
      evalLimits.max_attempts,
    ),
    maxCases: getBoundedPositiveIntegerField(evalConfig, 'max_cases', evalLimits.max_cases),
    // Receipt expiry must always follow the execution deadline, even with both gates off.
    receiptRetentionDays: Math.max(
      evalLimits.job_retention_days.maxValue,
      getBoundedPositiveIntegerField(
        evalConfig,
        'receipt_retention_days',
        evalLimits.receipt_retention_days,
      ),
    ),
    pilotTimeoutSeconds: getBoundedPositiveIntegerField(
      evalConfig,
      'pilot_timeout_seconds',
      evalLimits.pilot_timeout_seconds,
    ),
    decisionsPageSize: getBoundedPositiveIntegerField(
      evalConfig,
      'decisions_page_size',
      evalLimits.decisions_page_size,
    ),
    jobRetentionDays: getBoundedPositiveIntegerField(
      evalConfig,
      'job_retention_days',
      evalLimits.job_retention_days,
    ),
    expiryBatchSize: getBoundedPositiveIntegerField(
      evalConfig,
      'expiry_batch_size',
      evalLimits.expiry_batch_size,
    ),
    runsPerSet: getBoundedPositiveIntegerField(evalConfig, 'runs_per_set', evalLimits.runs_per_set),
    pageSize: pagination.default,
    maxPageSize: pagination.max,
  }
}
