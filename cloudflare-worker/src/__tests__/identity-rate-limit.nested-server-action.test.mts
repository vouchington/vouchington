import { createRateLimitProbe } from '../../test-helpers/src/rate-limit-probe.mts'
import { describe, expect, it } from 'vitest'
import { checkEdgeBuckets } from '@vouchington/rate-limit/edge'
import { getIdentityRateLimitBuckets } from '../identity-rate-limit.mts'

const checkConfiguredIdentityBuckets = (input: Parameters<typeof getIdentityRateLimitBuckets>[0]) =>
  checkEdgeBuckets(getIdentityRateLimitBuckets(input), input.ip)

const baseInput = {
  method: 'POST',
  pathname: '/some/page',
  ip: '1.2.3.4',
  isFullyCachedRoute: false,
  botTier: null,
  isServerAction: true,
} as const

describe('checkConfiguredIdentityBuckets — nested Server Action quotas', () => {
  it('passes after consuming generic mutating and Server Action quotas', async () => {
    const probe = createRateLimitProbe()
    const successfulLimiter = probe.binding(true)

    const result = await checkConfiguredIdentityBuckets({
      ...baseInput,
      env: {
        RATE_LIMITER_MUTATING: successfulLimiter,
        RATE_LIMITER_SERVER_ACTION: successfulLimiter,
      },
    })

    expect(result).toBe(true)
    expect(probe.keys()).toEqual([
      'anon:web:MUTATING:1.2.3.4',
      'server-action:web:MUTATING:1.2.3.4',
    ])
  })

  it('charges one bucket for every IPv6 address in a /64 network', async () => {
    const probe = createRateLimitProbe()
    const env = { RATE_LIMITER_MUTATING: probe.binding(true) }

    for (const ip of ['2001:db8:1:2::1', '2001:db8:1:2:ffff::9']) {
      await checkConfiguredIdentityBuckets({ ...baseInput, isServerAction: false, ip, env })
    }

    expect(probe.keys()).toEqual([
      'anon:web:MUTATING:2001:db8:1:2::/64',
      'anon:web:MUTATING:2001:db8:1:2::/64',
    ])
  })

  it('rejects after the generic quota passes and the Server Action quota fails', async () => {
    const probe = createRateLimitProbe()

    const result = await checkConfiguredIdentityBuckets({
      ...baseInput,
      botTier: 'unknown',
      env: {
        RATE_LIMITER_MUTATING: probe.binding(true),
        RATE_LIMITER_SERVER_ACTION: probe.binding(false),
      },
    })

    expect(result).toBe(false)
    expect(probe.keys()).toEqual([
      'anon:web:MUTATING:1.2.3.4',
      'server-action:web:MUTATING:1.2.3.4',
    ])
  })

  it('does not consume the Server Action quota when the generic mutating quota rejects', async () => {
    const probe = createRateLimitProbe()

    const result = await checkConfiguredIdentityBuckets({
      ...baseInput,
      env: {
        RATE_LIMITER_MUTATING: probe.binding(false),
        RATE_LIMITER_SERVER_ACTION: probe.binding(true),
      },
    })

    expect(result).toBe(false)
    expect(probe.keys()).toEqual(['anon:web:MUTATING:1.2.3.4'])
  })
})
