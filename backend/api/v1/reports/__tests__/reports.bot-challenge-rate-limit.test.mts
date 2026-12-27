import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Response as UndiciResponse } from 'undici'
import * as http from '@modules/utils/http'
import {
  BOT_CHALLENGE_REQUIRED,
  VOUCHA_BOT_CHALLENGE_TOKEN_HEADER,
} from '@ts-shared/utils/bot-challenge'
import { withTrustedLowScoreRequest } from '@voucha/test-helpers/trusted-low-score-request'
import {
  createTestUser,
  insertTestPost,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { closeScopedDynamicConfigContext } from '@voucha/test-helpers/dynamic-config'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import type { PrivateUser } from '@services/users/types'

const mockFetch = vi.hoisted(() => vi.fn<VitestLooseMock>())

describe('POST /api/v1/reports bot-challenge rate limits', () => {
  let postOwner: PrivateUser
  let postId: string
  let originalRouteConfig: ReturnType<typeof routeRateLimitConfig.getFields> | undefined
  let originalUserConfig: ReturnType<typeof rateLimitConfig.getFields> | undefined

  beforeAll(async () => {
    await routeRateLimitConfig.waitForInitialization()
    await rateLimitConfig.waitForInitialization()
    routeRateLimitConfig.unsubscribe()
    rateLimitConfig.unsubscribe()

    postOwner = await createTestUser()
    postId = await insertTestPost({
      createdById: postOwner.id,
      slug: `report-bot-rl-${crypto.randomUUID().slice(0, 8)}`,
      title: `Report Bot RL ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'Test body',
    })
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(http, 'getExternalFetch').mockReturnValue(mockFetch)
    vi.stubEnv('SKIP_CAPTCHA_VERIFICATION', 'false')
    mockFetch.mockImplementation(
      async () =>
        new UndiciResponse(
          JSON.stringify({ success: true, hostname: 'localhost', action: 'test' }),
        ),
    )
    originalRouteConfig = routeRateLimitConfig.getFields()
    originalUserConfig = rateLimitConfig.getFields()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true })
    overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      sensitive_tier0: 5,
      sensitive_tier1: 5,
      sensitive_tier2: 5,
      sensitive_tier3: 5,
      sensitive_tier4: 5,
      sensitive_tier5: 5,
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    if (originalRouteConfig) {
      overrideDynamicConfigFieldsForTest(routeRateLimitConfig, originalRouteConfig)
      originalRouteConfig = undefined
    }
    if (originalUserConfig) {
      overrideDynamicConfigFieldsForTest(rateLimitConfig, originalUserConfig)
      originalUserConfig = undefined
    }
  })

  afterAll(async () => {
    await closeScopedDynamicConfigContext([routeRateLimitConfig, rateLimitConfig])
  })

  it('does not spend the route allowance on a missing low-score bot challenge', async () => {
    const reporter = await createTestUser()
    await withTrustedLowScoreRequest(async request => {
      await request.authenticateAs(reporter)

      const first = await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .send({ entityType: 'post', entityId: postId, reason: 'spam' })
        .expect(403)
      expect(first.body.code).toBe(BOT_CHALLENGE_REQUIRED)

      const retry = await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .set(VOUCHA_BOT_CHALLENGE_TOKEN_HEADER, 'valid-token')
        .send({
          entityType: 'post',
          entityId: postId,
          reason: 'spam',
          cf_turnstile_response: 'valid-token',
        })
        .expect(201)

      expect(retry.headers['x-ratelimit-limit']).toBe('5')
      expect(retry.headers['x-ratelimit-remaining']).toBe('3')

      // Complete 3 more reports (4 total); the 5th is refused at the route limit.
      for (let i = 0; i < 3; i++) {
        await request
          .post('/api/v1/reports')
          .set('Content-Type', 'application/json')
          .send({
            entityType: 'post',
            entityId: postId,
            reason: 'spam',
            cf_turnstile_response: 't',
          })
          .expect(200)
      }
      await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .send({ entityType: 'post', entityId: postId, reason: 'spam', cf_turnstile_response: 't' })
        .expect(429)
    })
  })

  it('stops repeated missing bot-challenge attempts at their own ceiling', async () => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
      bot_challenge_attempt_max_requests: 3,
      bot_challenge_attempt_window_seconds: 60,
    })
    const reporter = await createTestUser()
    await withTrustedLowScoreRequest(async request => {
      await request.authenticateAs(reporter)

      await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .send({ entityType: 'post', entityId: postId, reason: 'spam' })
        .expect(403)
      await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .send({ entityType: 'post', entityId: postId, reason: 'spam' })
        .expect(403)
      await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .send({ entityType: 'post', entityId: postId, reason: 'spam' })
        .expect(429)

      const retry = await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .set(VOUCHA_BOT_CHALLENGE_TOKEN_HEADER, 'valid-token')
        .send({
          entityType: 'post',
          entityId: postId,
          reason: 'spam',
          cf_turnstile_response: 'valid-token',
        })
        .expect(201)
      expect(retry.headers['x-ratelimit-remaining']).toBe('3')
    })
  })

  it('still counts wrong or used-up bot-challenge tokens against the route allowance', async () => {
    mockFetch.mockImplementation(
      async () =>
        new UndiciResponse(
          JSON.stringify({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
        ),
    )
    const reporter = await createTestUser()
    await withTrustedLowScoreRequest(async request => {
      await request.authenticateAs(reporter)

      await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .set(VOUCHA_BOT_CHALLENGE_TOKEN_HEADER, 'used-up-token')
        .send({
          entityType: 'post',
          entityId: postId,
          reason: 'spam',
          cf_turnstile_response: 'used-up-token',
        })
        .expect(400)

      mockFetch.mockImplementation(
        async () =>
          new UndiciResponse(
            JSON.stringify({ success: true, hostname: 'localhost', action: 'test' }),
          ),
      )

      const retry = await request
        .post('/api/v1/reports')
        .set('Content-Type', 'application/json')
        .set(VOUCHA_BOT_CHALLENGE_TOKEN_HEADER, 'valid-token')
        .send({
          entityType: 'post',
          entityId: postId,
          reason: 'spam',
          cf_turnstile_response: 'valid-token',
        })
        .expect(201)
      expect(retry.headers['x-ratelimit-remaining']).toBe('2')
    })
  })

  it('rejects a concurrent missing-token request even if another request clears the session', async () => {
    const reporter = await createTestUser()
    await withTrustedLowScoreRequest(async request => {
      await request.authenticateAs(reporter)

      const [missing, valid] = await Promise.all([
        request
          .post('/api/v1/reports')
          .set('Content-Type', 'application/json')
          .send({ entityType: 'post', entityId: postId, reason: 'spam' }),
        request
          .post('/api/v1/reports')
          .set('Content-Type', 'application/json')
          .set(VOUCHA_BOT_CHALLENGE_TOKEN_HEADER, 'valid-token')
          .send({
            entityType: 'post',
            entityId: postId,
            reason: 'spam',
            cf_turnstile_response: 'valid-token',
          }),
      ])

      expect(missing.status).toBe(403)
      expect(missing.body.code).toBe(BOT_CHALLENGE_REQUIRED)
      expect(valid.status).toBe(201)
      expect(valid.headers['x-ratelimit-remaining']).toBe('3')
    })
  })
})
