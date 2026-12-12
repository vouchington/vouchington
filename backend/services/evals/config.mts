import { DynamicConfig } from '@data-stores/valkey'
import { getPaginationLimits } from '@services/pagination'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const evalLimits = {
  max_arms: { defaultValue: 4, maxValue: 10 },
  max_attempts: { defaultValue: 10, maxValue: 30 },
  max_cases: { defaultValue: 100, maxValue: 1_000 },
  job_retention_days: { defaultValue: 7, maxValue: 7 },
  runs_per_set: { defaultValue: 100, maxValue: 1_000 },
}

// Server-only gates. The eval owners retire each gate after its rollout stabilizes.
export const evalConfig = new DynamicConfig({
  key: 'evals',
  fieldTypes: {
    admin_enabled: 'boolean',
    moderator_enabled: 'boolean',
    max_arms: 'number',
    max_attempts: 'number',
    max_cases: 'number',
    job_retention_days: 'number',
    runs_per_set: 'number',
  },
  defaultFields: {
    admin_enabled: false,
    moderator_enabled: false,
    max_arms: evalLimits.max_arms.defaultValue,
    max_attempts: evalLimits.max_attempts.defaultValue,
    max_cases: evalLimits.max_cases.defaultValue,
    job_retention_days: evalLimits.job_retention_days.defaultValue,
    runs_per_set: evalLimits.runs_per_set.defaultValue,
  },
})

export function getEvalConfig() {
  const pagination = getPaginationLimits()
  return {
    adminEnabled: evalConfig.fields.get('admin_enabled') === true,
    moderatorEnabled: evalConfig.fields.get('moderator_enabled') === true,
    maxArms: getBoundedPositiveIntegerField(evalConfig, 'max_arms', evalLimits.max_arms),
    maxAttempts: getBoundedPositiveIntegerField(
      evalConfig,
      'max_attempts',
      evalLimits.max_attempts,
    ),
    maxCases: getBoundedPositiveIntegerField(evalConfig, 'max_cases', evalLimits.max_cases),
    jobRetentionDays: getBoundedPositiveIntegerField(
      evalConfig,
      'job_retention_days',
      evalLimits.job_retention_days,
    ),
    runsPerSet: getBoundedPositiveIntegerField(evalConfig, 'runs_per_set', evalLimits.runs_per_set),
    pageSize: pagination.default,
    maxPageSize: pagination.max,
  }
}
