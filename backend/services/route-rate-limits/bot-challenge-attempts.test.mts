import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  closeScopedDynamicConfigContext,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers/dynamic-config'
import { createRouteRateLimitKeyCleanup } from '@voucha/test-helpers/services/route-rate-limits/test-support'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import { checkRouteRateLimit } from './check.mts'
import { routeRateLimitConfig } from './config.mts'

describe('missing bot-challenge attempt limits', () => {
  const cleanup = createRouteRateLimitKeyCleanup()
  const reports = 'POST:/api/v1/reports'

  beforeAll(async () => {
    for (const config of [routeRateLimitConfig, rateLimitConfig]) {
      await config.waitForInitialization()
      config.unsubscribe()
    }
    overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      sensitive_tier0: 5,
      write_tier0: 15,
    })
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
      enabled: true,
      anon_sensitive: 5,
      signed_in_ip_multiplier: 2,
      bot_challenge_attempt_max_requests: 3,
      bot_challenge_attempt_window_seconds: 60,
    })
  })

  afterEach(async () => {
    await cleanup.cleanup()
  })

  afterAll(() => closeScopedDynamicConfigContext([routeRateLimitConfig, rateLimitConfig]))

  function freshIp() {
    return randomUUID()
      .replaceAll('-', '')
      .replace(/(.{4})(?=.)/g, '$1:')
  }

  async function member(route: string, ip = freshIp()) {
    const identity = {
      ip,
      userId: randomUUID(),
      sessionId: randomUUID(),
      deviceId: randomUUID(),
      userTrustTier: 0,
    }
    await cleanup.resetAndOwn(route, identity)
    return identity
  }

  it('keeps missing bot-challenge attempts off the route personal and IP allowances', async () => {
    const person = await member(reports)
    const missing = { ...person, missingBotChallenge: true }

    const firstAttempt = await checkRouteRateLimit(reports, missing, null)
    const secondAttempt = await checkRouteRateLimit(reports, missing, null)
    const thirdAttempt = await checkRouteRateLimit(reports, missing, null)

    expect(firstAttempt).toMatchObject({ limited: false, limit: 3, remaining: 1 })
    expect(secondAttempt).toMatchObject({ limited: false, limit: 3, remaining: 0 })
    expect(thirdAttempt).toMatchObject({ limited: true, limit: 3, remaining: 0 })

    // The normal route allowance is completely untouched.
    expect(await checkRouteRateLimit(reports, person, null)).toMatchObject({
      limited: false,
      limit: 5,
      remaining: 3,
    })
  })

  it('enforces the shared address ceiling for missing bot-challenge attempts', async () => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
      signed_in_ip_multiplier: 2,
      bot_challenge_attempt_max_requests: 2,
    })
    const ip = freshIp()
    const first = await member(reports, ip)
    const second = await member(reports, ip)
    const third = await member(reports, ip)
    const fourth = await member(reports, ip)

    // With threshold 2 (1 allowed per person), each neighbor hits their own limit after 1.
    expect(
      (await checkRouteRateLimit(reports, { ...first, missingBotChallenge: true }, null)).limited,
    ).toBe(false)
    expect(
      (await checkRouteRateLimit(reports, { ...second, missingBotChallenge: true }, null)).limited,
    ).toBe(false)
    expect(
      (await checkRouteRateLimit(reports, { ...third, missingBotChallenge: true }, null)).limited,
    ).toBe(false)
    expect(
      await checkRouteRateLimit(reports, { ...fourth, missingBotChallenge: true }, null),
    ).toMatchObject({
      limited: true,
      limit: 4,
      remaining: 0,
    })

    // Normal route bucket is still unused for the fourth person.
    expect(await checkRouteRateLimit(reports, fourth, null)).toMatchObject({
      limited: false,
      limit: 5,
      remaining: 3,
    })
  })

  it.each([
    ['POST:/api/v1/auth/email-address/login', 10],
    ['POST:/api/v1/auth/mfa/re-auth/email/verification', 5],
    ['POST:/api/v1/my/email-addresses/:email/verifications', 5],
    ['POST:/api/v1/communities/invite-redemptions', 15],
    ['POST:/api/v1/households/:id/invitations', 15],
    ['POST:/api/v1/copyright-notices', 5],
  ] as const)(
    'keeps %s on its normal route limit even when bot challenge is missing',
    async (route, limit) => {
      const person = await member(route)
      const result = await checkRouteRateLimit(
        route,
        { ...person, missingBotChallenge: true },
        null,
      )
      expect(result).toMatchObject({
        limited: false,
        limit,
        remaining: limit - 2,
      })
    },
  )

  it('keeps signed-out, API key, and email-dimension requests on the normal route limit', async () => {
    const ip = freshIp()
    const anon = { ip, missingBotChallenge: true }
    const apiKey = { ip, apiKeyId: randomUUID(), missingBotChallenge: true }
    const email = {
      ...(await member(reports, ip)),
      email: `tests+${randomUUID()}@voucha.ai`,
      missingBotChallenge: true,
    }
    await cleanup.resetAndOwn(reports, anon)
    await cleanup.resetAndOwn(reports, apiKey)
    await cleanup.resetAndOwn(reports, email)

    expect(await checkRouteRateLimit(reports, anon, null)).toMatchObject({
      limited: false,
      limit: 5,
      remaining: 3,
    })
    expect(await checkRouteRateLimit(reports, apiKey, null)).toMatchObject({
      limited: false,
      limit: 5,
      remaining: 2,
    })
    expect(await checkRouteRateLimit(reports, email, null)).toMatchObject({
      limited: false,
      limit: 5,
      remaining: 1,
    })
  })
})
