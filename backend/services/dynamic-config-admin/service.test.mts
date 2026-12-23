import { describe, expect, it } from 'vitest'
import { createTestUser, softDeleteUser } from '@voucha/test-helpers'
import {
  countDynamicConfigAuditRows,
  getDynamicConfigAuditRowId,
} from '@voucha/test-helpers/sql-dynamic-config'
import { createDynamicConfigTestKey } from '@voucha/test-helpers/dynamic-config'
import { saveDynamicConfigChange } from '@services/dynamic-config-audit'
import {
  getDynamicConfigNamespace,
  listDynamicConfigNamespaceHistory,
  updateDynamicConfigNamespace,
} from './service.mts'
import type { DynamicConfigUser } from './types.mts'

describe('dynamic-config-admin service authorization guards', () => {
  const regularUser: DynamicConfigUser = {
    id: 'user_regular',
    roles: [],
  }

  it('returns null when reading unknown or unauthorized namespaces', async () => {
    await expect(getDynamicConfigNamespace(regularUser, 'not-a-config')).resolves.toBeNull()
    await expect(getDynamicConfigNamespace(regularUser, 'feature-flags')).resolves.toBeNull()
  })

  it('returns null when updating unknown or unauthorized namespaces', async () => {
    await expect(
      updateDynamicConfigNamespace(regularUser, 'not-a-config', { memberships: true }),
    ).resolves.toBeNull()
    await expect(
      updateDynamicConfigNamespace(regularUser, 'feature-flags', { memberships: true }),
    ).resolves.toBeNull()
  })

  it('returns null when listing unauthorized namespace history', async () => {
    await expect(
      listDynamicConfigNamespaceHistory(regularUser, 'feature-flags'),
    ).resolves.toBeNull()
  })

  it('rejects a caller-supplied switch-on timestamp before recording an audit row', async () => {
    const admin = await createTestUser({ administrator: true })
    await expect(
      updateDynamicConfigNamespace(admin, 'copyright', {
        automaticProvisionalWithholdingSince: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow('automaticProvisionalWithholdingSince is managed by the switch')
    expect(await countDynamicConfigAuditRows('copyright', admin.id)).toBe(0)
  })

  it('returns null changed_by for soft-deleted users in namespace history', async () => {
    const admin = await createTestUser({ administrator: true })
    const actor = await createTestUser()
    await saveDynamicConfigChange({
      userId: actor.id,
      namespace: 'feature-flags',
      key: createDynamicConfigTestKey('history-actor'),
      saved: { before: {}, after: { memberships: true } },
      history: { before: { memberships: false }, after: { memberships: true } },
    })
    const auditId = await getDynamicConfigAuditRowId('feature-flags', actor.id)
    await softDeleteUser(actor.id)

    const history = await listDynamicConfigNamespaceHistory(admin, 'feature-flags')

    expect(history?.find(row => row.id === auditId)?.changed_by).toBeNull()
  })
})
