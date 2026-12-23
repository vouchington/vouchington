import { describe, expect, it } from 'vitest'
import { dynamicConfigRegistry } from '@services/dynamic-config-admin/registry'
import { readSavedDynamicConfigFields } from '@data-stores/valkey-core/saved-dynamic-config'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { withIsolatedDynamicConfigForTest } from '@voucha/test-helpers/isolated-dynamic-config'

const path = '/api/v1/dynamic-config/namespaces/copyright'

describe('copyright dynamic-config namespace on its own saved row', () => {
  it('validates against the saved values even when the server cache is stale', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    await withIsolatedDynamicConfigForTest(
      dynamicConfigRegistry.get('copyright')!,
      async config => {
        const restore = overrideDynamicConfigFieldsForTest(config, {
          dsaSorDatabaseFrom: '2026-10-03',
        })
        try {
          const response = await request
            .patch(path)
            .send({
              config: { reviewTargetMinutes: 30 },
              expected: { reviewTargetMinutes: 0 },
            })
            .expect(200)
          expect(response.body.changed).toBe(true)
          expect(await readSavedDynamicConfigFields(config.key)).toEqual({
            reviewTargetMinutes: 30,
          })
        } finally {
          restore()
        }
      },
    )
  })

  it('guards the withholding switch and its timestamp together', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    await withIsolatedDynamicConfigForTest(
      dynamicConfigRegistry.get('copyright')!,
      async config => {
        const toggle = (enabled: boolean) =>
          request.patch(path).send({
            config: { automaticProvisionalWithholding: enabled },
            expected: { automaticProvisionalWithholding: !enabled },
          })
        await toggle(true).expect(200)
        const since = config.getFields().automaticProvisionalWithholdingSince
        expect(since).toMatch(/^\d{4}-\d{2}-\d{2}T/)
        await toggle(true).expect(409)
        expect(config.getFields().automaticProvisionalWithholdingSince).toBe(since)
        await toggle(false).expect(200)
        expect(config.getFields().automaticProvisionalWithholdingSince).toBe('')
        const history = await request.get(`${path}/history`).expect(200)
        expect(history.body.history).toContainEqual(
          expect.objectContaining({
            changed_by: expect.objectContaining({ id: developer.id }),
            changed_fields: {
              automaticProvisionalWithholding: { previous: true, next: false },
              automaticProvisionalWithholdingSince: { previous: since, next: '' },
            },
          }),
        )
      },
    )
  })
})
