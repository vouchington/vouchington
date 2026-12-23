import { describe, expect, it } from 'vitest'
import { dynamicConfigValkeyClient } from '@data-stores/valkey/clients'
import {
  closeScopedDynamicConfigContext,
  createDynamicConfigTestKey,
} from '@voucha/test-helpers/dynamic-config'
import {
  deleteSavedDynamicConfigFields,
  seedSavedDynamicConfigFields,
} from '@voucha/test-helpers/sql-dynamic-config'
import { DynamicConfig } from '@data-stores/valkey/dynamic-config'

type Options = ConstructorParameters<typeof DynamicConfig>[0]

const createConfig = (key: string) =>
  new DynamicConfig({
    // The registered-key type guards product code. This test needs a key of its own.
    key: key as Options['key'],
    staleTtlSeconds: 0.001,
    fieldTypes: { limit: 'number', enabled: 'boolean', mode: 'string' },
    defaultFields: { limit: 1, enabled: false, mode: 'default' },
  })

describe('saved dynamic config values', () => {
  it('refill Valkey when a service starts and after Valkey is flushed', async () => {
    const key = createDynamicConfigTestKey('refill')
    // `mode` was saved before its type changed, and `removed` before the field was deleted.
    await seedSavedDynamicConfigFields(key, { limit: 7, enabled: true, mode: 3, removed: 'x' })
    const config = createConfig(key)
    const expected = { limit: 7, enabled: true, mode: 'default' }
    try {
      await config.waitForInitialization()
      expect(config.getFields()).toEqual(expected)

      await dynamicConfigValkeyClient.unlink([config.key])
      await expect
        .poll(async () => {
          await config.refresh()
          return (await dynamicConfigValkeyClient.hget(config.key, 'limit'))?.toString()
        })
        .toBe('7')
      expect(config.getFields()).toEqual(expected)
    } finally {
      await closeScopedDynamicConfigContext([config])
      await dynamicConfigValkeyClient.unlink([config.key])
      await deleteSavedDynamicConfigFields(key)
    }
  })
})
