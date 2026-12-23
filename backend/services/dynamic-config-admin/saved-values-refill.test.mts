import { describe, expect, it } from 'vitest'
import type { QueryExecutor } from '@data-stores/psql'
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
import { createSavedFieldsLoader } from '@data-stores/valkey-core/saved-dynamic-config'

type Options = ConstructorParameters<typeof DynamicConfig>[0]

const createConfig = (key: string) =>
  new DynamicConfig({
    // The registered-key type guards product code. This test needs a key of its own.
    key: key as Options['key'],
    fieldTypes: { limit: 'number', enabled: 'boolean', mode: 'string' },
    defaultFields: { limit: 1, enabled: false, mode: 'default' },
  })

describe('saved dynamic config values', () => {
  it('refill Valkey when a service starts after Valkey is flushed', async () => {
    const key = createDynamicConfigTestKey('refill')
    // `mode` was saved before its type changed, and `removed` before the field was deleted.
    await seedSavedDynamicConfigFields(key, { limit: 7, enabled: true, mode: 3, removed: 'x' })
    const expected = { limit: 7, enabled: true, mode: 'default' }
    const first = createConfig(key)
    const configs = [first]
    try {
      await first.waitForInitialization()
      expect(first.getFields()).toEqual(expected)

      await dynamicConfigValkeyClient.unlink([first.key])
      const restarted = createConfig(key)
      configs.push(restarted)
      await restarted.waitForInitialization()
      expect(restarted.getFields()).toEqual(expected)
      const copied = await dynamicConfigValkeyClient.hget(first.key, 'limit')
      expect(copied?.toString()).toBe('7')
    } finally {
      await closeScopedDynamicConfigContext(configs)
      await dynamicConfigValkeyClient.unlink([first.key])
      await deleteSavedDynamicConfigFields(key)
    }
  })
  it('load once PostgreSQL answers when the first read fails', async () => {
    const answers = [
      () => Promise.reject(new Error('PostgreSQL is down')),
      () => Promise.resolve({ rows: [{ configuration_key: 'retry', fields: { limit: 7 } }] }),
    ]
    const query = (() => answers.shift()!()) as unknown as QueryExecutor
    const load = createSavedFieldsLoader({ key: 'retry', fieldTypes: { limit: 'number' } }, query)
    await expect(load()).resolves.toEqual({ limit: 7 })
    expect(answers).toHaveLength(0)
  })
})
