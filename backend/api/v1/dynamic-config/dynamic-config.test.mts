import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { countDynamicConfigAuditRows, createTestUser } from '@voucha/test-helpers'
import { dynamicConfigRegistry } from '@services/dynamic-config-admin/registry'
import { withIsolatedDynamicConfigForTest } from '@voucha/test-helpers/isolated-dynamic-config'
import type { PrivateUser } from '@services/users/types'

describe('dynamic-config', () => {
  let admin: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
    regularUser = await createTestUser({ administrator: false })
  })

  describe('GET /api/v1/dynamic-config/namespaces', () => {
    it('lists all registered namespaces for administrators', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      const response = await request.get('/api/v1/dynamic-config/namespaces').expect(200)

      expect(response.body.namespaces.map((item: { namespace: string }) => item.namespace)).toEqual(
        expect.arrayContaining([
          'feature-flags',
          'vote-weight-config',
          'recaptcha-config',
          'post-content-limits-config',
          'rate-limit-thresholds',
          'route-rate-limit-config',
          'bloom-filter-config',
          'rss-feed-discoverability-config',
          'rss-feed-crawl-config',
          'user-import-export-config',
          'data-retention-config',
          'web-risk-config',
        ]),
      )
    })

    it('hides namespaces from non-admin users without namespace grants', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      const response = await request.get('/api/v1/dynamic-config/namespaces').expect(200)

      expect(response.body.namespaces).toEqual([])
    })
  })

  describe('GET /api/v1/dynamic-config/namespaces/:namespace', () => {
    it('returns a namespace with field metadata for administrators', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      const response = await request
        .get('/api/v1/dynamic-config/namespaces/feature-flags')
        .expect(200)

      expect(response.body.namespace.namespace).toBe('feature-flags')
      expect(response.body.namespace.fields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'memberships', type: 'boolean' }),
          expect.objectContaining({ name: 'fediverse', type: 'boolean' }),
        ]),
      )
    })

    it('returns 403 for non-admin users without namespace grants', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request.get('/api/v1/dynamic-config/namespaces/feature-flags').expect(403)
    })

    it('returns 404 for unknown namespaces', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      await request.get('/api/v1/dynamic-config/namespaces/not-a-config').expect(404)
    })
  })

  describe('PATCH /api/v1/dynamic-config/namespaces/:namespace', () => {
    it('rejects a stale edit and accepts a retry after reload', async () => {
      const namespace = 'route-rate-limit-config'
      const path = `/api/v1/dynamic-config/namespaces/${namespace}`
      const field = 'activitypub_inbox_attempt_max_requests'
      const other = await createTestUser({ administrator: true })
      const first = createRequest()
      const second = createRequest()
      await first.authenticateAs(admin)
      await second.authenticateAs(other)
      await withIsolatedDynamicConfigForTest(dynamicConfigRegistry.get(namespace)!, async () => {
        const loaded = (await first.get(path).expect(200)).body.namespace.config[field]
        const save = (request: typeof first, value: number, expected: number) =>
          request.patch(path).send({ expected: { [field]: expected }, config: { [field]: value } })
        await save(first, 301, loaded).expect(200)
        const stale = await save(second, 302, loaded).expect(409)
        expect(stale.body).toMatchObject({
          code: 'DYNAMIC_CONFIG_CONFLICT',
          current: { [field]: 301 },
        })
        expect(await countDynamicConfigAuditRows(namespace, admin.id)).toBe(1)
        expect(await countDynamicConfigAuditRows(namespace, other.id)).toBe(0)
        const refreshed = (await second.get(path).expect(200)).body.namespace.config[field]
        expect(refreshed).toBe(301)
        await save(second, 302, refreshed).expect(200)
        expect(await countDynamicConfigAuditRows(namespace, other.id)).toBe(1)
      })
    })

    it('updates a field, records audit history, and returns changed fields', async () => {
      const namespace = 'feature-flags'
      const entry = dynamicConfigRegistry.get(namespace)!
      const original = entry.config
      await withIsolatedDynamicConfigForTest(entry, async config => {
        expect(config.key).toMatch(/^dynamic-config:test-/)
        const request = createRequest()
        await request.authenticateAs(admin)

        const patchResponse = await request
          .patch(`/api/v1/dynamic-config/namespaces/${namespace}`)
          .send({ config: { memberships: true }, expected: { memberships: false } })
          .expect(200)

        expect(patchResponse.body.changed).toBe(true)
        expect(patchResponse.body.namespace.config.memberships).toBe(true)

        const historyResponse = await request
          .get(`/api/v1/dynamic-config/namespaces/${namespace}/history`)
          .expect(200)

        const history = historyResponse.body.history as Array<{ changed_by: { id: string } | null }>
        expect(history.find(row => row.changed_by?.id === admin.id)).toMatchObject({
          namespace,
          changed_by: { id: admin.id },
          changed_fields: {
            memberships: expect.objectContaining({ previous: expect.any(Boolean), next: true }),
          },
        })
      })
      expect(entry.config).toBe(original)
    })

    it('does not write audit rows for no-op updates', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      const before = await request
        .get('/api/v1/dynamic-config/namespaces/recaptcha-config')
        .expect(200)
      const enabled = before.body.namespace.config.enabled as boolean
      const beforeCount = await countDynamicConfigAuditRows('recaptcha-config', admin.id)

      const response = await request
        .patch('/api/v1/dynamic-config/namespaces/recaptcha-config')
        .send({ config: { enabled }, expected: { enabled } })
        .expect(200)

      expect(response.body.changed).toBe(false)
      expect(await countDynamicConfigAuditRows('recaptcha-config', admin.id)).toBe(beforeCount)
    })

    it('returns validation errors for invalid updates', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)

      await request
        .patch('/api/v1/dynamic-config/namespaces/feature-flags')
        .send({ config: { memberships: 'yes' }, expected: { memberships: false } })
        .expect(400)

      await request.patch('/api/v1/dynamic-config/namespaces/feature-flags').send({}).expect(422)

      await request
        .patch('/api/v1/dynamic-config/namespaces/recaptcha-config')
        .send({ config: { block_threshold: 2 }, expected: { block_threshold: 2 } })
        .expect(400)

      await request
        .patch('/api/v1/dynamic-config/namespaces/vote-weight-config')
        .send({ config: { threshold_30_days_ms: 1 }, expected: { threshold_30_days_ms: 1 } })
        .expect(400)

      await request
        .patch('/api/v1/dynamic-config/namespaces/post-content-limits-config')
        .send({
          config: { experience_topic_ids_max_items: 0 },
          expected: { experience_topic_ids_max_items: 0 },
        })
        .expect(400)

      await request
        .patch('/api/v1/dynamic-config/namespaces/rss-feed-crawl-config')
        .send({ config: { tier2_sla_ms: 1 }, expected: { tier2_sla_ms: 1 } })
        .expect(400)

      await request
        .patch('/api/v1/dynamic-config/namespaces/rss-feed-crawl-config')
        .send({
          config: { should_ignore_robots_txt: 'yes' },
          expected: { should_ignore_robots_txt: false },
        })
        .expect(400)

      await request
        .patch('/api/v1/dynamic-config/namespaces/user-import-export-config')
        .send({
          config: { sync_export_max_items: 50_001 },
          expected: { sync_export_max_items: 50_001 },
        })
        .expect(400)

      await request
        .patch('/api/v1/dynamic-config/namespaces/web-risk-config')
        .send({ config: { enabled: 'yes' }, expected: { enabled: false } })
        .expect(400)
    })

    it('enforces the ActivityPub inbox rate-limit ranges', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)

      await request
        .patch('/api/v1/dynamic-config/namespaces/route-rate-limit-config')
        .send({
          expected: {
            activitypub_inbox_attempt_max_requests: 300,
            activitypub_inbox_attempt_window_seconds: 60,
          },
          config: {
            activitypub_inbox_attempt_max_requests: 300,
            activitypub_inbox_attempt_window_seconds: 60,
          },
        })
        .expect(200)

      for (const config of [
        { activitypub_inbox_attempt_max_requests: 0 },
        { activitypub_inbox_attempt_max_requests: 10_001 },
        { activitypub_inbox_attempt_window_seconds: 0 },
        { activitypub_inbox_attempt_window_seconds: 3_601 },
        { activitypub_inbox_attempt_window_seconds: 1.5 },
        { activitypub_inbox_max_requests: 0 },
        { activitypub_inbox_max_requests: 10_001 },
        { activitypub_inbox_window_seconds: 0 },
        { activitypub_inbox_window_seconds: 3_601 },
        { activitypub_inbox_window_seconds: 1.5 },
      ]) {
        await request
          .patch('/api/v1/dynamic-config/namespaces/route-rate-limit-config')
          .send({ config, expected: config })
          .expect(400)
      }
    })

    it('returns 403 for non-admin users without namespace grants', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request
        .patch('/api/v1/dynamic-config/namespaces/feature-flags')
        .send({ config: { memberships: true }, expected: { memberships: false } })
        .expect(403)
    })
  })

  describe('removed specialized dynamic config routes', () => {
    it('returns 404 for old dynamic config-specific admin routes', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)

      await request.get('/api/v1/vote-weight-config').expect(404)
      await request.get('/api/v1/recaptcha-config').expect(404)
      await request.get('/api/v1/post-content-limits-config').expect(404)
      await request.get('/api/v1/rate-limit-config').expect(404)
      await request.get('/api/v1/rate-limit-config/route').expect(404)
      await request.get('/api/v1/valkey/bloom-filter-config').expect(404)
    })
  })
})
