import { afterEach, beforeEach } from 'vitest'
import { featureFlagsConfig } from '../services/feature-flags/config.mts'
import { overrideDynamicConfigFieldsForTest } from './dynamic-config.mts'

type FeatureFlagName = keyof typeof featureFlagsConfig.defaultFields

/**
 * Turns server feature flags on before each test in the describe block and restores them after.
 * The config is detached from Valkey pub/sub first, so another fork's namespace update cannot flip
 * a flag mid-test.
 */
export function useFeatureFlags(...names: FeatureFlagName[]): void {
  let restore: (() => void) | undefined

  beforeEach(async () => {
    await featureFlagsConfig.waitForInitialization()
    await featureFlagsConfig.close()
    restore = overrideDynamicConfigFieldsForTest(
      featureFlagsConfig,
      Object.fromEntries(names.map(name => [name, true])),
    )
  })

  afterEach(() => {
    restore?.()
    restore = undefined
  })
}
