import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const MAX_CLASSIFIER_SLOTS = 20
const defaults = { enabled: false, plus_slots: 2, pro_slots: 5, discovery_boost: 1 }

export const moderatorEvalsConfig = new DynamicConfig({
  key: 'moderator-evals',
  fieldTypes: {
    enabled: 'boolean',
    plus_slots: 'number',
    pro_slots: 'number',
    discovery_boost: 'number',
  },
  defaultFields: defaults,
})

export function moderatorEvalsEnabled(): boolean {
  return moderatorEvalsConfig.getFields()['enabled'] === true
}

export function classifierSlotLimit(plan: string | null | undefined): number {
  if (plan !== 'plus' && plan !== 'pro') return 0
  const field = plan === 'plus' ? 'plus_slots' : 'pro_slots'
  return getBoundedPositiveIntegerField(moderatorEvalsConfig, field, {
    defaultValue: defaults[field],
    maxValue: MAX_CLASSIFIER_SLOTS,
  })
}

export const MAX_DISCOVERY_BOOST = 100

export function getDiscoveryBoost(): number {
  if (!moderatorEvalsEnabled()) return 0
  const weight = moderatorEvalsConfig.getFields()['discovery_boost']
  return typeof weight === 'number' &&
    Number.isInteger(weight) &&
    weight >= 0 &&
    weight <= MAX_DISCOVERY_BOOST
    ? weight
    : defaults.discovery_boost
}
