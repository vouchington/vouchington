import { createRateLimitProbe } from '../../test-helpers/src/rate-limit-probe.mts'
import { describe, expect, it } from 'vitest'

import { checkBotRateLimit } from '../rate-limit.mts'

describe('checkBotRateLimit', () => {
  it('blocks when bot rate limit is exceeded', async () => {
    const result = await checkBotRateLimit({
      env: {
        RATE_LIMITER_GET_HEAD: {
          limit: async () => ({ success: false }),
        },
      },
      method: 'GET',
      pathname: '/blog',
      ip: '2.2.2.2',
    })

    expect(result).toBe(false)
  })

  it('allows when no bindings are configured', async () => {
    const result = await checkBotRateLimit({
      env: {},
      method: 'GET',
      pathname: '/api/v1/posts',
      ip: '1.1.1.1',
    })

    expect(result).toBe(true)
  })

  it('blocks when ip is null and binding is configured', async () => {
    const result = await checkBotRateLimit({
      env: {
        RATE_LIMITER_GET_HEAD: {
          limit: async () => ({ success: true }),
        },
      },
      method: 'GET',
      pathname: '/api/v1/posts',
      ip: null,
    })

    expect(result).toBe(false)
  })

  it('uses the bot key prefix on the mutating binding for POST requests', async () => {
    const probe = createRateLimitProbe()

    await checkBotRateLimit({
      env: {
        RATE_LIMITER_MUTATING: probe.binding(true),
      },
      method: 'POST',
      pathname: '/api/v1/posts',
      ip: '1.1.1.1',
    })

    expect(probe.keys()).toEqual(['bot:api:MUTATING:1.1.1.1'])
  })

  it('shares one bot mutating key across POST, PUT, PATCH, and DELETE', async () => {
    const probe = createRateLimitProbe()
    const env = {
      RATE_LIMITER_MUTATING: probe.binding(true),
    }

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      await checkBotRateLimit({
        env,
        method,
        pathname: '/api/v1/posts',
        ip: '1.1.1.1',
      })
    }

    expect(probe.keys()).toEqual(Array(4).fill('bot:api:MUTATING:1.1.1.1'))
  })

  it('uses web area for non-API paths', async () => {
    const probe = createRateLimitProbe()

    await checkBotRateLimit({
      env: {
        RATE_LIMITER_GET_HEAD: probe.binding(true),
      },
      method: 'GET',
      pathname: '/blog',
      ip: '1.1.1.1',
    })

    expect(probe.keys()).toEqual(['bot:web:GET:1.1.1.1'])
  })
})
