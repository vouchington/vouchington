import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { dynamicConfigValkeyClient } from '@data-stores/valkey'

describe('Gemini switch config', () => {
  it('starts enabled when the retired key still stores it as off', async () => {
    const retiredKey = 'dynamic-config:gemini-text'
    await dynamicConfigValkeyClient.hset(retiredKey, { enabled: 'false' })
    onTestFinished(async () => {
      await dynamicConfigValkeyClient.del([retiredKey])
    })

    vi.resetModules()
    const { geminiConfig } = await import('../gemini-config.mts')
    await geminiConfig.waitForInitialization()

    expect(geminiConfig.getFields().enabled).toBe(true)
  })
})
