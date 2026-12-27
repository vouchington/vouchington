import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestMembership,
  createTestUser,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { closeScopedDynamicConfigContext } from '@voucha/test-helpers/dynamic-config'
import { contributionLimitConfig } from '@services/contribution-gating/limits-config'

import type { PrivateUser } from '@services/users/types'
import { processRssFeedImportRow } from '@services/user-import-export/rss-feed-imports'
import { backendResponseContracts } from '../../../../test-helpers/api-fixtures/response-contracts.mts'
import { validateResponseContract } from '../../../../test-helpers/api-fixtures/contract-schema.mts'

describe('POST /api/v1/rss-feeds', () => {
  let user: PrivateUser
  let originalPlaywright: string | undefined

  beforeAll(async () => {
    await contributionLimitConfig.waitForInitialization()
    contributionLimitConfig.unsubscribe()
    user = await createTestUser()
  })

  beforeEach(() => {
    originalPlaywright = process.env.PLAYWRIGHT_TEST
    process.env.PLAYWRIGHT_TEST = 'true'
  })

  afterEach(() => {
    if (originalPlaywright === undefined) {
      delete process.env.PLAYWRIGHT_TEST
    } else {
      process.env.PLAYWRIGHT_TEST = originalPlaywright
    }
  })

  afterAll(async () => {
    await closeScopedDynamicConfigContext([contributionLimitConfig])
  })

  it('returns a pending import, then its status endpoint reports the created feed', async () => {
    const random = Math.random().toString(36).slice(2, 8)
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/rss-feeds')
      .send({ rss_feed_url: `https://post-create-${random}.example.com/feed.xml` })
      .expect(202)
    expect(
      validateResponseContract(
        backendResponseContracts['POST:/api/v1/rss-feeds']!.schema,
        response.body,
      ),
    ).toEqual([])

    expect(response.body.import).toMatchObject({ total_rows: 1, pending_rows: 1 })
    expect(response.body.status_url).toBe(`/api/v1/my/import/rss-feeds/${response.body.import.id}`)
    expect(response.headers.location).toBe(response.body.status_url)
    const pending = await request.get(response.body.status_url).expect(200)
    expect(pending.body.rows).toMatchObject([{ status: 'pending' }])
    const otherRequest = createRequest()
    await otherRequest.authenticateAs(await createTestUser())
    await otherRequest.get(response.body.status_url).expect(404)
    await processRssFeedImportRow(response.body.import.id, pending.body.rows[0].id)
    const completed = await request.get(response.body.status_url).expect(200)
    expect(completed.body.rows).toMatchObject([
      { status: 'source_created', entity_id: expect.any(String) },
    ])
  })

  it('accepts duplicate submissions as independent pending imports', async () => {
    const random = Math.random().toString(36).slice(2, 8)
    const feedUrl = `https://post-dup-${random}.example.com/feed.xml`
    const request = createRequest()
    await request.authenticateAs(user)

    const first = await request
      .post('/api/v1/rss-feeds')
      .send({ rss_feed_url: feedUrl })
      .expect(202)

    const response = await request
      .post('/api/v1/rss-feeds')
      .send({ rss_feed_url: feedUrl })
      .expect(202)

    expect(response.body.import.id).not.toBe(first.body.import.id)
  })

  it('should reject unknown create fields with generated-schema 422', async () => {
    const random = Math.random().toString(36).slice(2, 8)
    const request = createRequest()
    await request.authenticateAs(user)

    await request
      .post('/api/v1/rss-feeds')
      .send({
        rss_feed_url: `https://post-strict-${random}.example.com/feed.xml`,
        title: 'Extra field',
      })
      .expect(422)
  })

  it('should return 422 for invalid URL', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/rss-feeds')
      .send({ rss_feed_url: 'not-a-url' })
      .expect(422)
    expect(response.body).toMatchObject({ code: 'INVALID_URL' })
  })

  it('should accept follow: false in body', async () => {
    const random = Math.random().toString(36).slice(2, 8)
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/rss-feeds')
      .send({
        rss_feed_url: `https://post-nofollow-${random}.example.com/feed.xml`,
        follow: false,
      })
      .expect(202)

    expect(response.body.import.pending_rows).toBe(1)
  })

  it('returns 429 with Retry-After, retry_after_seconds, and can_upgrade when submission quota is exceeded', async () => {
    const restore = overrideDynamicConfigFieldsForTest(contributionLimitConfig, {
      rss_feed_just_joined_short_limit: 1,
      rss_feed_just_joined_short_window_seconds: 3_600,
      rss_feed_plus_short_limit: 1,
      rss_feed_plus_short_window_seconds: 600,
    })
    try {
      const freshUser = await createTestUser()
      const freshRequest = createRequest()
      await freshRequest.authenticateAs(freshUser)

      await freshRequest
        .post('/api/v1/rss-feeds')
        .send({ rss_feed_url: `https://quota-free-1-${crypto.randomUUID()}.example.com/feed.xml` })
        .expect(202)

      const freeLimited = await freshRequest
        .post('/api/v1/rss-feeds')
        .send({ rss_feed_url: `https://quota-free-2-${crypto.randomUUID()}.example.com/feed.xml` })
        .expect(429)

      const freeRetryAfter = Number(freeLimited.headers['retry-after'])
      expect(freeRetryAfter).toBeGreaterThan(0)
      expect(freeRetryAfter).toBeLessThanOrEqual(3_600)
      expect(freeLimited.body).toMatchObject({
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: freeRetryAfter,
        can_upgrade: true,
      })

      const plusUser = await createTestUser()
      await createTestMembership({ user_id: plusUser.id, plan: 'plus' })
      const plusRequest = createRequest()
      await plusRequest.authenticateAs(plusUser)

      await plusRequest
        .post('/api/v1/rss-feeds')
        .send({ rss_feed_url: `https://quota-plus-1-${crypto.randomUUID()}.example.com/feed.xml` })
        .expect(202)

      const plusLimited = await plusRequest
        .post('/api/v1/rss-feeds')
        .send({ rss_feed_url: `https://quota-plus-2-${crypto.randomUUID()}.example.com/feed.xml` })
        .expect(429)

      const plusRetryAfter = Number(plusLimited.headers['retry-after'])
      expect(plusRetryAfter).toBeGreaterThan(0)
      expect(plusRetryAfter).toBeLessThanOrEqual(600)
      expect(plusLimited.body).toMatchObject({
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: plusRetryAfter,
        can_upgrade: false,
      })
    } finally {
      restore()
    }
  })
})
