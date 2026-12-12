import { DynamicConfig } from '@data-stores/valkey'
import { getPaginationLimits } from '@services/pagination'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const evalLimits = {
  max_cases: { defaultValue: 100, maxValue: 1_000 },
  runs_per_set: { defaultValue: 100, maxValue: 1_000 },
}

// Server-only gates. The eval owners retire each gate after its rollout stabilizes.
export const evalConfig = new DynamicConfig({
  key: 'evals',
  fieldTypes: {
    admin_enabled: 'boolean',
    moderator_enabled: 'boolean',
    max_cases: 'number',
    runs_per_set: 'number',
  },
  defaultFields: {
    admin_enabled: false,
    moderator_enabled: false,
    max_cases: evalLimits.max_cases.defaultValue,
    runs_per_set: evalLimits.runs_per_set.defaultValue,
  },
})

export function getEvalConfig() {
  const pagination = getPaginationLimits()
  return {
    adminEnabled: evalConfig.fields.get('admin_enabled') === true,
    moderatorEnabled: evalConfig.fields.get('moderator_enabled') === true,
    maxCases: getBoundedPositiveIntegerField(evalConfig, 'max_cases', evalLimits.max_cases),
    runsPerSet: getBoundedPositiveIntegerField(evalConfig, 'runs_per_set', evalLimits.runs_per_set),
    pageSize: pagination.default,
    maxPageSize: pagination.max,
  }
}
