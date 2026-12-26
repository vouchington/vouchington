import { describe, expect, it, onTestFinished } from 'vitest'
import { DynamicConfig } from '@data-stores/valkey/dynamic-config'
import { dynamicConfigValkeyClient } from '@data-stores/valkey/clients'
import { readSavedDynamicConfigFields } from '@data-stores/valkey-core/saved-dynamic-config'
import { createTestUser } from '@voucha/test-helpers'
import {
  closeScopedDynamicConfigContext,
  createDynamicConfigTestKey,
} from '@voucha/test-helpers/dynamic-config'
import {
  deleteSavedDynamicConfigFields,
  seedSavedDynamicConfigFields,
} from '@voucha/test-helpers/sql-dynamic-config'
import { dynamicConfigRegistry } from './registry.mts'
import { getDynamicConfigNamespace, updateDynamicConfigNamespace } from './service.mts'
import { DynamicConfigConflict } from './update.mts'

type Options = ConstructorParameters<typeof DynamicConfig>[0]

const namespace = 'feature-flags'
const entry = dynamicConfigRegistry.get(namespace)!
const { fieldTypes, defaultFields } = entry.config
const oldDefault = defaultFields.memberships as boolean

/** Starts a config as one deploy would, under a key that only this test uses. */
function useKey() {
  const key = createDynamicConfigTestKey('unstored')
  const configs: DynamicConfig[] = []
  const registered = entry.config
  onTestFinished(async () => {
    entry.config = registered
    await closeScopedDynamicConfigContext(configs)
    await dynamicConfigValkeyClient.unlink([`dynamic-config:${key}`])
    await deleteSavedDynamicConfigFields(key)
  })
  return {
    key,
    async deploy(changedDefaults: Options['defaultFields'] = {}) {
      await Promise.all(configs.map(config => config.close()))
      const config = new DynamicConfig({
        // The registered-key type guards product code. This test needs a key of its own.
        key: key as Options['key'],
        fieldTypes,
        defaultFields: { ...defaultFields, ...changedDefaults },
      })
      configs.push(config)
      await config.waitForInitialization()
      entry.config = config
      return config
    },
  }
}

async function readStored(config: DynamicConfig, field: string): Promise<string | undefined> {
  return (await dynamicConfigValkeyClient.hget(config.key, field))?.toString()
}

describe('dynamic config defaults', () => {
  it('are not written to Valkey at start or by a save that submits one unchanged', async () => {
    const admin = await createTestUser({ administrator: true })
    const config = await useKey().deploy()
    expect(await readStored(config, 'memberships')).toBeUndefined()

    const result = await updateDynamicConfigNamespace(admin, namespace, {
      memberships: oldDefault,
    })

    expect(result?.changed).toBe(false)
    expect(await readStored(config, 'memberships')).toBeUndefined()
    expect(config.getFields().memberships).toBe(oldDefault)
  })

  it('apply when changed, except where a value was saved', async () => {
    const { key, deploy } = useKey()
    // The saved value equals the old default: saving it is what keeps it.
    await seedSavedDynamicConfigFields(key, { fediverse: defaultFields.fediverse })
    await deploy()

    const changed = { memberships: !oldDefault, fediverse: !defaultFields.fediverse }
    const next = await deploy(changed)

    expect(next.getFields()).toMatchObject({
      memberships: !oldDefault,
      fediverse: defaultFields.fediverse,
    })
  })

  it('do not turn the first edit after they change into a conflict', async () => {
    const admin = await createTestUser({ administrator: true })
    const { key, deploy } = useKey()
    await deploy()
    await deploy({ memberships: !oldDefault })

    const view = await getDynamicConfigNamespace(admin, namespace)
    const shown = view!.config.memberships as boolean
    await updateDynamicConfigNamespace(admin, namespace, { memberships: !shown }, undefined, {
      memberships: shown,
    })

    expect(await readSavedDynamicConfigFields(key)).toEqual({ memberships: !shown })
    expect(entry.config.getFields().memberships).toBe(!shown)
  })

  it('still refuse an edit of a value that another save replaced', async () => {
    const admin = await createTestUser({ administrator: true })
    const { deploy } = useKey()
    await deploy({ memberships: !oldDefault })
    const edit = () =>
      updateDynamicConfigNamespace(admin, namespace, { memberships: oldDefault }, undefined, {
        memberships: !oldDefault,
      })
    await edit()

    await expect(edit()).rejects.toBeInstanceOf(DynamicConfigConflict)
  })

  it('do not stop the admin page from copying a saved value that equals one', async () => {
    const admin = await createTestUser({ administrator: true })
    const { key, deploy } = useKey()
    const config = await deploy()
    // As after a save that did not reach Valkey: the value in effect already matches.
    await seedSavedDynamicConfigFields(key, { memberships: oldDefault })

    await getDynamicConfigNamespace(admin, namespace)

    expect(await readStored(config, 'memberships')).toBe(oldDefault ? '1' : '0')
    const next = await deploy({ memberships: !oldDefault })
    expect(next.getFields().memberships).toBe(oldDefault)
  })
})
