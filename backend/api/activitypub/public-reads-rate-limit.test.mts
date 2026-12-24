import { describe, expect, it } from 'vitest'
import { createRequest, nextTestRequestIp } from '@voucha/test-helpers/api/server'
import { useRouteRateLimitConfigSnapshot } from '@voucha/test-helpers/api/route-rate-limit-config-snapshot'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getSiteOrigin } from '@modules/utils'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { v7 } from 'uuid'

const ourHostname = new URL(getSiteOrigin()).hostname

describe('public federation reads', () => {
  useRouteRateLimitConfigSnapshot()

  it.each([
    ['webfinger', () => `/.well-known/webfinger?resource=acct:${v7()}@${ourHostname}`, 404],
    ['actor', () => `/ap/users/${v7()}`, 404],
    ['nodeinfo', () => '/nodeinfo/2.0', 200],
  ])('limits %s requests by source address', async (_name, path, status) => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
      enabled: true,
      // The request that reaches the threshold is refused.
      anon_read: 2,
      anon_read_ttl: 60,
    })
    const request = createRequest()
    const ip = nextTestRequestIp()

    await request.get(path()).set('x-forwarded-for', ip).expect(status)
    const limited = await request.get(path()).set('x-forwarded-for', ip).expect(429)

    expect(limited.headers['cache-control'] ?? '').not.toContain('public')
    await request.get(path()).set('x-forwarded-for', nextTestRequestIp()).expect(status)
  })
})
