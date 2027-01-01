import { mintUuidv7 } from '@vouchington/session-jwt'
import {
  createSignedDeviceJwt,
  createSignedSessionJwt,
  TEST_SESSION_JWT_PUBLIC_KEYS_B64,
} from '../../test-helpers/jwt-fixtures.mts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index.mts'
import { createContext } from '../../test-helpers/src/mock-env.mts'
import { requiredMockCall } from '../../test-helpers/src/required-mock-call.mts'

const env = {
  BACKEND_ORIGIN: 'https://backend.example.com',
  WEB_ORIGIN: 'https://web.example.com',
  CACHE_PLACEHOLDER_NONCE: 'placeholder-secret-at-least-32-chars',
}

describe('Worker cache reads', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each(['known', 'unknown'])('shares the clean URL for a %s bot referral', async tier => {
    const context = createContext(env)
    const dispatch = vi.spyOn(context.exports.CachedOrigin, 'fetch')
    const origin = vi.fn<(request: Request) => Promise<Response>>(
      async () =>
        new Response('<html></html>', {
          headers: { 'content-type': 'text/html', 'cache-control': 'public' },
        }),
    )
    vi.stubGlobal('fetch', origin)
    for (const suffix of ['&referrer=alice&referrer=bob', '']) {
      const request = new Request(`https://voucha.ai/explore?q=cards${suffix}`, {
        headers: { 'user-agent': 'Googlebot/2.1' },
      })
      if (tier === 'known')
        Object.defineProperty(request, 'cf', {
          value: { botManagement: { verifiedBot: true } },
        })
      const response = await worker.fetch(request, env, context)
      expect(response.headers.get('x-voucha-bot-tier')).toBe(tier)
      expect(response.headers.get('x-voucha-cache')).toBe('DISPATCHED')
      await response.text()
    }
    const [referral, init] = requiredMockCall(dispatch.mock.calls, 0)
    const [clean, cleanInit] = requiredMockCall(dispatch.mock.calls, 1)
    expect(referral.url).toBe(clean.url)
    expect(init.props).toEqual(cleanInit.props)
    expect(init.props.audience).toBe('bot')
    expect(new URL(requiredMockCall(origin.mock.calls, 0)[0].url).search).toBe('?q=cards')
  })

  it.each(['GET', 'HEAD'])('keeps a human referral on the direct %s request', async method => {
    const origin = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null))
    vi.stubGlobal('fetch', origin)
    const context = createContext(env)
    const dispatch = vi.spyOn(context.exports.CachedOrigin, 'fetch')
    await worker.fetch(
      new Request('https://voucha.ai/explore?referrer=alice', { method }),
      env,
      context,
    )
    expect(dispatch).not.toHaveBeenCalled()
    const [request] = requiredMockCall(origin.mock.calls, 0)
    expect(request.method).toBe(method)
    expect(new URL(request.url).search).toBe('?referrer=alice')
  })

  it.each(['HEAD', 'GET'])('fills a single full entry starting with %s', async first => {
    const context = createContext(env)
    const fetchMiss = context.exports.CachedOrigin.fetch
    let entry: Response | undefined
    const dispatch = vi
      .spyOn(context.exports.CachedOrigin, 'fetch')
      .mockImplementation(async (request, init) => {
        entry ??= await fetchMiss(request, init)
        return entry.clone()
      })
    const origin = vi.fn<(request: Request) => Promise<Response>>(
      async (request: Request) =>
        new Response(request.method === 'GET' ? '[]' : null, {
          headers: {
            'content-type': 'application/json',
            'cache-control': 'public',
            'content-length': '2',
            etag: '"countries"',
          },
        }),
    )
    vi.stubGlobal('fetch', origin)
    for (const method of [first, first === 'HEAD' ? 'GET' : 'HEAD']) {
      const response = await worker.fetch(
        new Request('https://voucha.ai/api/v1/countries', { method }),
        env,
        context,
      )
      expect(response.status).toBe(200)
      expect(response.headers.get('x-voucha-cache-result')).toBe(method === first ? 'MISS' : 'HIT')
      expect(response.headers.get('content-length')).toBe('2')
      expect(response.headers.get('etag')).toBe('"countries"')
      expect(response.body === null).toBe(method === 'HEAD')
      expect(await response.text()).toBe(method === 'HEAD' ? '' : '[]')
    }
    expect(origin).toHaveBeenCalledOnce()
    const [a, init] = requiredMockCall(dispatch.mock.calls, 0)
    const [b, other] = requiredMockCall(dispatch.mock.calls, 1)
    expect([a.method, b.method]).toEqual(['GET', 'GET'])
    expect(a.url).toBe(b.url)
    expect(init.props).toEqual(other.props)
  })

  it.each(['signed-in', 'unverified'])(
    'bypasses for a %s bot referral without forwarding attribution',
    async state => {
      const did = mintUuidv7()
      const dt = await createSignedDeviceJwt({ did })
      const st = await createSignedSessionJwt({ did, uid: mintUuidv7(), sid: mintUuidv7() })
      const sessionEnv = {
        ...env,
        VOUCHA_SESSION_JWT_PUBLIC_KEYS_B64: TEST_SESSION_JWT_PUBLIC_KEYS_B64,
      }
      const origin = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null))
      vi.stubGlobal('fetch', origin)
      const response = await worker.fetch(
        new Request('https://voucha.ai/explore?referrer=alice', {
          method: 'HEAD',
          headers: {
            'user-agent': 'Googlebot/2.1',
            cookie: `dt=${dt}; st=${state === 'signed-in' ? st : `${st}invalid`}`,
          },
        }),
        sessionEnv,
        createContext(sessionEnv),
      )
      expect(response.headers.get('x-voucha-cache')).toBe('BYPASS')
      const [request] = requiredMockCall(origin.mock.calls, 0)
      expect(request.method).toBe('HEAD')
      expect(new URL(request.url).search).toBe('')
    },
  )

  it('charges an unknown bot HEAD referral once on a cache miss', async () => {
    const limit = vi.fn<() => Promise<{ success: boolean }>>(async () => ({ success: false }))
    const limitedEnv = { ...env, RATE_LIMITER_GET_HEAD: { limit } }
    const origin = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', origin)
    const response = await worker.fetch(
      new Request('https://voucha.ai/explore?referrer=alice', {
        method: 'HEAD',
        headers: { 'user-agent': 'Googlebot/2.1', 'cf-connecting-ip': '1.1.1.1' },
      }),
      limitedEnv,
      createContext(limitedEnv),
    )
    expect(response.status).toBe(429)
    expect(response.body).toBeNull()
    expect(response.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(limit).toHaveBeenCalledOnce()
    expect(origin).not.toHaveBeenCalled()
  })
})
