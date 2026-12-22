import { describe, expect, it } from 'vitest'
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
        const dependency = await submit(40 * day).expect(409)
        expect(dependency.body.current.threshold_7_days_ms).toBe(20 * day)
      } finally {
        restore()
      }
      expect(config.getFields().threshold_30_days_ms).toBe(40 * day)
      expect(await countDynamicConfigAuditRows(namespace, developer.id)).toBe(0)
      expect(await countDynamicConfigAuditRows(namespace, other.id)).toBe(1)
    })
  })

  it('returns a server error after applying the config when its audit insert fails', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    const requestId = crypto.randomUUID()
    const namespace = 'feature-flags'
    const entry = dynamicConfigRegistry.get(namespace)!
    await withIsolatedDynamicConfigForTest(entry, async config => {
      const previous = config.getFields().memberships
      const next = !previous
      const beforeCount = await countDynamicConfigAuditRows(namespace, developer.id)
      const { result: response, error } = await withPostgresPoolQueryFailureForTest(
        '/* recordDynamicConfigChange */',
        () =>
          request
            .patch(`/api/v1/dynamic-config/namespaces/${namespace}`)
            .set('x-request-id', requestId)
            .send({ config: { memberships: next }, expected: { memberships: previous } })
            .expect(500),
        { command: 'INSERT', requestId },
      )

      expect(error).toMatchObject({ code: '25P02' })
      expect(response.body).toMatchObject({
        code: 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY',
        message: 'Setting saved without a history entry',
        request_id: requestId,
      })
      expect(config.getFields().memberships).toBe(next)
      await config.refresh()
      expect(config.getFields().memberships).toBe(next)
      await expect(countDynamicConfigAuditRows(namespace, developer.id)).resolves.toBe(beforeCount)
    })
  })
})
