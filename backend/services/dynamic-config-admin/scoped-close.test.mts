import { EventEmitter } from 'node:events'
import { describe, expect, it, onTestFinished } from 'vitest'
import { dynamicConfigValkeyClient } from '@data-stores/valkey/clients'
import {
  closeScopedDynamicConfigContext,
  createDynamicConfigForTest,
  createDynamicConfigTestKey,
} from '@voucha/test-helpers/dynamic-config'
import { waitForEmitterEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'

describe('closing scoped DynamicConfigs', () => {
  it('keeps updates flowing to other configs when a scoped config closes', async () => {
    const key = createDynamicConfigTestKey('scoped-close')
    const options = { key, fieldTypes: { limit: 'number' }, defaultFields: { limit: 1 } } as const
    const scoped = createDynamicConfigForTest({
      ...options,
      key: createDynamicConfigTestKey('scoped-close'),
    })
    const reader = createDynamicConfigForTest(options)
    const writer = createDynamicConfigForTest(options)
    onTestFinished(async () => {
      await closeScopedDynamicConfigContext([scoped, reader, writer])
      await dynamicConfigValkeyClient.unlink([reader.key])
    })
    await Promise.all([scoped, reader, writer].map(config => config.waitForInitialization()))

    await closeScopedDynamicConfigContext([scoped])

    const updates = new EventEmitter()
    reader.fields.set = (name, value) => {
      Map.prototype.set.call(reader.fields, name, value)
      updates.emit('updated')
      return reader.fields
    }
    const updated = waitForEmitterEvent(updates, 'updated')
    await Promise.all([updated, writer.setFields({ limit: 2 })])

    expect(reader.fields.get('limit')).toBe(2)
  })
})
