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

describe('signed-in browsers sharing an address', () => {
  const cleanup = createRouteRateLimitKeyCleanup()
  const reports = 'POST:/api/v1/reports'

  beforeAll(async () => {
    for (const config of [routeRateLimitConfig, rateLimitConfig]) {
      await config.waitForInitialization()
      config.unsubscribe()
    }
    overrideDynamicConfigFieldsForTest(rateLimitConfig, { sensitive_tier0: 5 })
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true })
  })

  afterEach(async () => {
    await cleanup.cleanup()
  })
  afterAll(() => closeScopedDynamicConfigContext([routeRateLimitConfig, rateLimitConfig]))

  async function members(route: string, count: number) {
    const ip = randomUUID()
      .replaceAll('-', '')
      .replace(/(.{4})(?=.)/g, '$1:')
    return Promise.all(
      Array.from({ length: count }, async () => {
        const identity = {
          ip,
          userId: randomUUID(),
          sessionId: randomUUID(),
          deviceId: randomUUID(),
          userTrustTier: 0,
        }
        await cleanup.resetAndOwn(route, identity)
        return identity
      }),
    )
  }

  it('lets six members report together and still stops one at their own threshold', async () => {
    const people = await members(reports, 6)
    const results = await Promise.all(
      people.map(person => checkRouteRateLimit(reports, person, null)),
    )
    for (const result of results)
      expect(result).toMatchObject({ limited: false, limit: 5, remaining: 3 })
    for (let attempt = 2; attempt <= 5; attempt++) {
      expect((await checkRouteRateLimit(reports, people[0]!, null)).limited).toBe(attempt === 5)
    }
  })

  it.each([
    'POST:/api/v1/auth/email-address/login',
    'POST:/api/v1/auth/mfa/re-auth/email/verification',
    'POST:/api/v1/my/email-addresses/:email/verifications',
    'POST:/api/v1/copyright-notices',
  ])('keeps the original address threshold for %s', async route => {
    const limit = route.endsWith('/login') ? 10 : 5
    const people = await members(route, limit)
    for (const [index, person] of people.entries()) {
      expect(await checkRouteRateLimit(route, person, null)).toMatchObject({
        limited: index + 1 === limit,
        limit,
      })
    }
  })

  it('leaves the address allowance unchanged on personal refusals and retries', async () => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { signed_in_ip_multiplier: 2 })
    const people = await members(reports, 5)
    for (let attempt = 1; attempt <= 8; attempt++) {
      expect((await checkRouteRateLimit(reports, people[0]!, null)).limited).toBe(attempt >= 5)
    }
    // Four personal successes plus four neighbors leave one allowed request before ten.
    const results = []
    for (const neighbor of people.slice(1)) {
      results.push(await checkRouteRateLimit(reports, neighbor, null))
    }
    expect(results.at(-1)).toMatchObject({ limited: false, limit: 10, remaining: 1 })
  })

  it('reports the tighter address allowance and refuses at its configured ceiling', async () => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { signed_in_ip_multiplier: 2 })
    const people = await members(reports, 10)
    const results = []
    for (const person of people) results.push(await checkRouteRateLimit(reports, person, null))
    expect(results.slice(0, 9).map(result => result.limited)).toEqual(Array(9).fill(false))
    expect(results.slice(-3)).toMatchObject([
      { limit: 10, remaining: 1, limited: false },
      { limit: 10, remaining: 0, limited: false },
      { limit: 10, remaining: 0, limited: true },
    ])
  })
})
