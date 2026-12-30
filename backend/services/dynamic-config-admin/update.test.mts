import { describe, expect, it, vi } from 'vitest'
import { readSavedDynamicConfigFields } from '@data-stores/valkey-core/saved-dynamic-config'
import { createTestUser } from '@voucha/test-helpers'
import { withIsolatedDynamicConfigForTest } from '@voucha/test-helpers/isolated-dynamic-config'
import { seedSavedDynamicConfigFields } from '@voucha/test-helpers/sql-dynamic-config'
import { DynamicConfig } from '@data-stores/valkey/dynamic-config'
import { DynamicConfigNotApplied, publishSavedFields } from './publish.mts'
import { dynamicConfigRegistry } from './registry.mts'
import { updateDynamicConfigNamespace } from './service.mts'

const namespace = 'feature-flags'
const entry = dynamicConfigRegistry.get(namespace)!

describe('saving dynamic config', () => {
  it('keeps both of two edits to different fields that are saved together', async () => {
    const admin = await createTestUser({ administrator: true })
    await withIsolatedDynamicConfigForTest(entry, async config => {
      const { memberships, fediverse } = config.getFields()
      await Promise.all([
        updateDynamicConfigNamespace(admin, namespace, { memberships: !memberships }, undefined, {
          memberships: memberships!,
        }),
        updateDynamicConfigNamespace(admin, namespace, { fediverse: !fediverse }, undefined, {
          fediverse: fediverse!,
        }),
      ])
      const expected = { memberships: !memberships, fediverse: !fediverse }
      expect(await readSavedDynamicConfigFields(config.key)).toEqual(expected)
      expect(config.getFields()).toMatchObject(expected)
    })
  })

  it('copies the start time again when a failed copyright switch is saved again', async () => {
    const admin = await createTestUser({ administrator: true })
    const copyright = dynamicConfigRegistry.get('copyright')!
    await withIsolatedDynamicConfigForTest(copyright, async config => {
      const switchOn = () =>
        updateDynamicConfigNamespace(admin, 'copyright', { automaticProvisionalWithholding: true })
      const spy = vi.spyOn(config, 'setFields').mockRejectedValueOnce(new Error('Valkey is down'))
      try {
        await expect(switchOn()).rejects.toBeInstanceOf(DynamicConfigNotApplied)
        expect(config.getFields().automaticProvisionalWithholding).toBe(false)
        await switchOn()
      } finally {
        spy.mockRestore()
      }
      const saved = await readSavedDynamicConfigFields(config.key)
      expect(saved.automaticProvisionalWithholdingSince).toMatch(/^\d{4}-/)
      expect(config.getFields()).toMatchObject(saved)
    })
  })

  it('sends the newer value when another save commits while an older one is copied', async () => {
    await withIsolatedDynamicConfigForTest(entry, async config => {
      // Observe the publisher's writes without its first pub/sub echo racing the correction.
      config.unsubscribe()
      const previous = config.getFields().memberships!
      await seedSavedDynamicConfigFields(config.key, { memberships: !previous })
      const { prototype } = DynamicConfig
      const copyToValkey = (fields: typeof config.defaultFields) =>
        prototype.setFields.call(config, fields)
      const spy = vi.spyOn(config, 'setFields').mockImplementationOnce(async fields => {
        await seedSavedDynamicConfigFields(config.key, { memberships: previous })
        await copyToValkey(fields)
      })
      try {
        await publishSavedFields(entry, { memberships: !previous })
        expect(spy.mock.calls.map(([fields]) => fields.memberships)).toEqual([!previous, previous])
      } finally {
        spy.mockRestore()
      }
      expect(config.getFields().memberships).toBe(previous)
    })
  })
})
