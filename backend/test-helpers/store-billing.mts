import { afterEach, beforeEach } from 'vitest'
import { membershipBillingControls } from '../services/memberships/purchase-controls.mts'
import { overrideDynamicConfigFieldsForTest } from './dynamic-config.mts'

/**
 * Turns the three store billing switches on before each test in the describe block and restores
 * them after. The config is detached from Valkey pub/sub first, so another fork's namespace update
 * cannot flip a switch mid-test.
 */
export function useStoreBilling(): void {
  let restore: (() => void) | undefined

  beforeEach(async () => {
    await membershipBillingControls.waitForInitialization()
    await membershipBillingControls.close()
    restore = overrideDynamicConfigFieldsForTest(membershipBillingControls, {
      apple_app_store_enabled: true,
      google_play_enabled: true,
      microsoft_store_enabled: true,
    })
  })

  afterEach(() => {
    restore?.()
    restore = undefined
  })
}
