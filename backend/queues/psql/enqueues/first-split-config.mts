import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaults = {
  partitionFirstSplitValidateTimeoutMs: 1_800_000,
  partitionFirstSplitMarginMs: 604_800_000,
  partitionFirstSplitSafetyMs: 86_400_000,
  partitionFirstSplitRangeDays: 30,
  partitionFirstSplitLockTimeoutMs: 2000,
  partitionFirstSplitDeferMs: 30_000,
}
export const firstSplitConfig = new DynamicConfig({
  key: 'postgresql',
  fieldTypes: {
    partitionFirstSplitValidateTimeoutMs: 'number',
    partitionFirstSplitMarginMs: 'number',
    partitionFirstSplitSafetyMs: 'number',
    partitionFirstSplitRangeDays: 'number',
    partitionFirstSplitLockTimeoutMs: 'number',
    partitionFirstSplitDeferMs: 'number',
  },
  defaultFields: defaults,
})
function field(name: keyof typeof defaults, maxValue: number) {
  return getBoundedPositiveIntegerField(firstSplitConfig, name, {
    defaultValue: defaults[name],
    maxValue,
  })
}
export async function firstSplitOptions() {
  await firstSplitConfig.waitForInitialization()
  return {
    validateTimeoutMs: field('partitionFirstSplitValidateTimeoutMs', 7_200_000),
    marginMs: field('partitionFirstSplitMarginMs', 2_592_000_000),
    safetyMs: field('partitionFirstSplitSafetyMs', 2_592_000_000),
    rangeDays: field('partitionFirstSplitRangeDays', 366),
    lockTimeoutMs: field('partitionFirstSplitLockTimeoutMs', 5000),
    deferMs: field('partitionFirstSplitDeferMs', 300_000),
  }
}
