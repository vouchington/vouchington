import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaults = { default_hours: 168, minimum_hours: 72 }
const maxHours = 8760

export const postProofDeadlineConfig = new DynamicConfig({
  key: 'post-proof-deadline-config',
  fieldTypes: { default_hours: 'number', minimum_hours: 'number' },
  defaultFields: defaults,
})

export function getPostProofDeadlineConfig() {
  const minimumHours = getBoundedPositiveIntegerField(postProofDeadlineConfig, 'minimum_hours', {
    defaultValue: defaults.minimum_hours,
    maxValue: maxHours,
  })
  const defaultHours = getBoundedPositiveIntegerField(postProofDeadlineConfig, 'default_hours', {
    defaultValue: defaults.default_hours,
    maxValue: maxHours,
  })
  return { minimumHours, defaultHours: Math.max(minimumHours, defaultHours) }
}
