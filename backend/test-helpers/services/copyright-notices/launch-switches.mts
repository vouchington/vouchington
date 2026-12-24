import { afterEach, beforeEach } from 'vitest'
import { copyrightConfig } from '../../../services/copyright-notices/config.mts'
import { overrideDynamicConfigFieldsForTest } from '../../dynamic-config.mts'

type CopyrightLaunchSwitch = 'euRedress' | 'staydownMatching' | 'trustedFlaggerPriority'

/**
 * Turns off-by-default copyright features on before each test in the describe block and restores
 * them after. The config is detached from Valkey pub/sub first, so another fork's namespace update
 * cannot flip a switch mid-test.
 */
export function useCopyrightSwitches(...switches: CopyrightLaunchSwitch[]): void {
  let restore: (() => void) | undefined

  beforeEach(async () => {
    await copyrightConfig.waitForInitialization()
    await copyrightConfig.close()
    restore = overrideDynamicConfigFieldsForTest(
      copyrightConfig,
      Object.fromEntries(switches.map(name => [name, true])),
    )
  })

  afterEach(() => {
    restore?.()
    restore = undefined
  })
}
