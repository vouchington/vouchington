import { logger } from '@ts-shared/utils/logger'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { registerNativeAddonShutdown } from './native-addon-shutdown.mts'

type DrainCallback = () => Promise<void>

describe('registerNativeAddonShutdown', () => {
  it('registers a drain callback that sequences native addon shutdown', async () => {
    const drainCallbacks: DrainCallback[] = []
    const consoleLines: string[] = []

    registerNativeAddonShutdown({
      addGracefulShutdownDrainCallback: callback => {
        drainCallbacks.push(callback)
        return 1
      },
      beginNativeAddonShutdown: () => {
        consoleLines.push('begin')
      },
      waitForNativeAddonWorkToDrain: async () => {
        consoleLines.push('wait')
      },
    })

    const drainCallback = drainCallbacks[0]
    expect(drainCallback).toBeDefined()

    const info = vi.spyOn(logger, 'info').mockImplementation(message => {
      consoleLines.push(message)
    })
    onTestFinished(() => info.mockRestore())
    await drainCallback!()

    expect(consoleLines).toEqual([
      'Workers: draining native addon work...',
      'begin',
      'wait',
      'Workers: native addon work drained.',
    ])
  })
})
