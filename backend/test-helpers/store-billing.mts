import { afterEach, beforeEach } from 'vitest'
import { membershipBillingControls } from '../services/memberships/purchase-controls.mts'
import { overrideDynamicConfigFieldsForTest } from './dynamic-config.mts'

/**
 * Turns the three store billing switches on and returns their restore function. The config is
 * detached from Valkey pub/sub first, so another fork's namespace update cannot flip a switch
 * mid-test.
 */
export async function enableStoreBillingForTest(): Promise<() => void> {
  await membershipBillingControls.waitForInitialization()
  await membershipBillingControls.close()
  return overrideDynamicConfigFieldsForTest(membershipBillingControls, {
    apple_app_store_enabled: true,
    google_play_enabled: true,
    microsoft_store_enabled: true,
  })
}

/** Turns the store billing switches on before each test in the describe block. */
export function useStoreBilling(): void {
  let restore: (() => void) | undefined

  beforeEach(async () => {
    restore = await enableStoreBillingForTest()
  })

  afterEach(() => {
    restore?.()
    restore = undefined
  })
}
