import { describe, expect, it } from 'vitest'
import { SPEND_CAP_MAX_VALUES } from '@services/ai-usage/spend-cap-config'
import { validateDynamicConfigUpdate } from 'valkyries/dynamic-config'
import { normalizeFields } from '@vouchington/dynamic-config'
import { dynamicConfigRegistry } from './registry.mts'

describe('registered AI spend-cap field rules', () => {
  it('allows zero as a cap value and enforces the configured integer bounds', () => {
    const entry = dynamicConfigRegistry.get('ai-spend-cap')
    if (!entry) throw new Error('ai-spend-cap registry entry missing')

    const current = normalizeFields(entry, entry.config.defaultFields)
    expect(
      validateDynamicConfigUpdate(entry, current, { daily_cap_microunits: 0 }).changes,
    ).toMatchObject({ daily_cap_microunits: 0 })

    for (const value of [-1, 1.5, SPEND_CAP_MAX_VALUES.daily_cap_microunits + 1]) {
      expect(() =>
        validateDynamicConfigUpdate(entry, current, { daily_cap_microunits: value }),
      ).toThrow('daily_cap_microunits')
    }
  })
})

describe('eval worker settings', () => {
  it('rejects receipt ages, pilot timeouts and Decisions pages outside their integer bounds', () => {
    const entry = dynamicConfigRegistry.get('evals')!
    const current = normalizeFields(entry, entry.config.defaultFields)
    for (const days of [6, 9.5, 15]) {
      expect(() =>
        validateDynamicConfigUpdate(entry, current, { receipt_retention_days: days }),
      ).toThrow('receipt_retention_days')
    }
    for (const seconds of [0, 1.5, 121]) {
      expect(() =>
        validateDynamicConfigUpdate(entry, current, { pilot_timeout_seconds: seconds }),
      ).toThrow('pilot_timeout_seconds')
    }
    for (const size of [0, 1.5, 9]) {
      expect(() =>
        validateDynamicConfigUpdate(entry, current, { decisions_page_size: size }),
      ).toThrow('decisions_page_size')
    }
  })
})
