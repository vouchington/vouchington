import { readSavedDynamicConfigFields } from '@data-stores/valkey-core/saved-dynamic-config'
import { describe, expect, it, vi } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createRequest } from '@voucha/test-helpers/api/server'
import { countDynamicConfigAuditRows, createTestUser } from '@voucha/test-helpers'
import { withPostgresPoolQueryFailureForTest } from '@voucha/test-helpers/postgres-pool-query-failure'
import { dynamicConfigRegistry } from '@services/dynamic-config-admin/registry'
import { withIsolatedDynamicConfigForTest } from '@voucha/test-helpers/isolated-dynamic-config'
import { dynamicConfigApiFixtureCases } from '../../../../test-helpers/api-fixtures/dynamic-config-cases.mts'

describe('PATCH /api/v1/dynamic-config/namespaces/:namespace failure outcomes', () => {
  it('prefers a stale vote-age conflict to a cached ordering error without writing', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    const namespace = 'vote-weight-config'
    const path = '/api/v1/dynamic-config/namespaces/vote-weight-config'
    const day = 86_400_000
    await withIsolatedDynamicConfigForTest(dynamicConfigRegistry.get(namespace)!, async config => {
      const loaded = (await request.get(path).expect(200)).body.namespace.config
      expect(loaded).toMatchObject({ threshold_7_days_ms: 7 * day, threshold_30_days_ms: 30 * day })
      const other = await createTestUser({ extraRoles: ['developer'] })
      const competing = createRequest()
      await competing.authenticateAs(other)
      await competing
        .patch(path)
        .send({
          expected: { threshold_7_days_ms: 7 * day, threshold_30_days_ms: 30 * day },
          config: { threshold_7_days_ms: 20 * day, threshold_30_days_ms: 40 * day },
        })
        .expect(200)
      const submit = (expected: number) =>
        request.patch(path).send({
          config: { threshold_30_days_ms: 15 * day },
          expected: { threshold_30_days_ms: expected },
        })
      const stale = await submit(loaded.threshold_30_days_ms).expect(409)
      expect(stale.body.code).toBe('DYNAMIC_CONFIG_CONFLICT')
      // Native clients test against this fixture, so it must hold exactly what the server returns.
      const fixture = dynamicConfigApiFixtureCases.find(
        ({ id }) => id === 'native.dynamic-config.update.conflict-related-settings',
      )!
      expect(stale.body.current).toEqual((fixture.body as { current: unknown }).current)
      await submit(40 * day).expect(400)
      const restore = overrideDynamicConfigFieldsForTest(config, { threshold_7_days_ms: 25 * day })
      try {
        // The saved 20 days decide, not the 25 days that this process has cached.
        await submit(40 * day).expect(400)
        await request
          .patch(path)
          .send({
            config: { threshold_30_days_ms: 22 * day },
            expected: { threshold_30_days_ms: 40 * day },
          })
          .expect(200)
      } finally {
        restore()
      }
      expect(config.getFields().threshold_30_days_ms).toBe(22 * day)
      expect(await countDynamicConfigAuditRows(namespace, developer.id)).toBe(1)
      expect(await countDynamicConfigAuditRows(namespace, other.id)).toBe(1)
    })
  })

  it('changes nothing when the save fails', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    const requestId = crypto.randomUUID()
    const namespace = 'feature-flags'
    await withIsolatedDynamicConfigForTest(dynamicConfigRegistry.get(namespace)!, async config => {
      const previous = config.getFields().memberships
      const { result: response } = await withPostgresPoolQueryFailureForTest(
        '/* saveDynamicConfigChange */',
        () =>
          request
            .patch(`/api/v1/dynamic-config/namespaces/${namespace}`)
            .set('x-request-id', requestId)
            .send({ config: { memberships: !previous }, expected: { memberships: previous } })
            .expect(500),
        { requestId },
      )
      expect(response.body.code).not.toBe('DYNAMIC_CONFIG_SAVED_NOT_APPLIED')
      expect(config.getFields().memberships).toBe(previous)
      expect(await readSavedDynamicConfigFields(config.key)).toEqual({})
      expect(await countDynamicConfigAuditRows(namespace, developer.id)).toBe(0)
    })
  })

  it('keeps a saved change that Valkey refused, and applies it when the namespace is opened', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    const requestId = crypto.randomUUID()
    const namespace = 'feature-flags'
    const path = `/api/v1/dynamic-config/namespaces/${namespace}`
    await withIsolatedDynamicConfigForTest(dynamicConfigRegistry.get(namespace)!, async config => {
      const previous = config.getFields().memberships
      const next = !previous
      const setFields = vi
        .spyOn(config, 'setFields')
        .mockRejectedValueOnce(new Error('Valkey is unavailable'))
      try {
        const response = await request
          .patch(path)
          .set('x-request-id', requestId)
          .send({ config: { memberships: next }, expected: { memberships: previous } })
          .expect(500)
        expect(response.body).toMatchObject({
          code: 'DYNAMIC_CONFIG_SAVED_NOT_APPLIED',
          message: 'Setting saved but not in effect yet',
          request_id: requestId,
        })
        expect(config.getFields().memberships).toBe(previous)
        expect(await readSavedDynamicConfigFields(config.key)).toEqual({ memberships: next })
        expect(await countDynamicConfigAuditRows(namespace, developer.id)).toBe(1)

        const reloaded = await request.get(path).expect(200)
        expect(reloaded.body.namespace.config.memberships).toBe(next)
        expect(config.getFields().memberships).toBe(next)
      } finally {
        setFields.mockRestore()
      }
    })
  })
})
