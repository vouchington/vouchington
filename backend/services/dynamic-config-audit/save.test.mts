import { beforeAll, describe, expect, it } from 'vitest'
import { readSavedDynamicConfigFields } from '@data-stores/valkey-core/saved-dynamic-config'
import type { PrivateUser } from '@services/users/types'
import { createTestUser, getDynamicConfigChangeLogRows } from '@voucha/test-helpers'
import { createDynamicConfigTestKey } from '@voucha/test-helpers/dynamic-config'
import { saveDynamicConfigChange } from './save.mts'

describe('saveDynamicConfigChange', () => {
  let admin: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
  })

  const save = (key: string, before: Record<string, unknown>, after: Record<string, unknown>) =>
    saveDynamicConfigChange({
      userId: admin.id,
      namespace: key,
      key,
      saved: { before, after },
      history: { before, after },
    })

  it('saves values with a history entry for each change', async () => {
    const key = createDynamicConfigTestKey('save')
    expect(await save(key, {}, { limit: 2 })).toBe(true)
    expect(await save(key, { limit: 2 }, { limit: 3, enabled: true })).toBe(true)

    expect(await readSavedDynamicConfigFields(key)).toEqual({ limit: 3, enabled: true })
    expect(await getDynamicConfigChangeLogRows(key)).toEqual([
      {
        configuration_key: key,
        revised_by_id: admin.id,
        changes: {
          limit: { before: 2, after: 3 },
          enabled: { before: null, after: true },
        },
      },
      {
        configuration_key: key,
        revised_by_id: admin.id,
        changes: { limit: { before: null, after: 2 } },
      },
    ])
  })

  it('writes neither the values nor history when the saved values changed first', async () => {
    const key = createDynamicConfigTestKey('save-race')
    const outcomes = await Promise.all([save(key, {}, { limit: 2 }), save(key, {}, { limit: 3 })])

    expect(outcomes.filter(Boolean)).toHaveLength(1)
    expect(await readSavedDynamicConfigFields(key)).toEqual({ limit: outcomes[0] ? 2 : 3 })
    expect(await getDynamicConfigChangeLogRows(key)).toHaveLength(1)
  })
})
