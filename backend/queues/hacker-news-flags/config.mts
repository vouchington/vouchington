import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaults = {
  batch_size: 100,
  readmission_interval_seconds: 3600,
  repair_interval_seconds: 86400,
}
export const hackerNewsFlagsMaxValues = {
  batch_size: 1000,
  readmission_interval_seconds: 86400,
  repair_interval_seconds: 604800,
}
export const hackerNewsFlagsConfig = new DynamicConfig({
  key: 'hacker-news-flags-config',
  fieldTypes: {
    batch_size: 'number',
    readmission_interval_seconds: 'number',
    repair_interval_seconds: 'number',
  },
  defaultFields: defaults,
})
export function getHackerNewsFlagsLimit(field: keyof typeof defaults): number {
  return getBoundedPositiveIntegerField(hackerNewsFlagsConfig, field, {
    defaultValue: defaults[field],
    maxValue: hackerNewsFlagsMaxValues[field],
  })
}
