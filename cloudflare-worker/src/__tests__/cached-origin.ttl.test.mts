import { afterEach, describe, expect, it, vi } from 'vitest'
import { CachedOrigin } from '../cached-origin.mts'
import type { CachedOriginProps, Env } from '../types.mts'

const buildOrigin = (props: CachedOriginProps, env: Env = {}) =>
  new CachedOrigin({ props, waitUntil: () => {}, passThroughOnException: () => {} }, env)

describe('CachedOrigin cache TTL', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    { audience: 'anon', ttl: '30' },
    { audience: 'bot', ttl: '86400' },
  ] as const)(
    'sets the $audience cache TTL for a public origin response and strips shared-cache-volatile headers',
    async ({ audience, ttl }) => {
      globalThis.fetch = vi.fn<VitestLooseMock>(() =>
        Promise.resolve(
          new Response('ok', {
            headers: {
              'cache-control': 'public',
              'content-security-policy': "script-src 'nonce-stale'",
            },
          }),
        ),
      ) as unknown as typeof fetch

      const origin = buildOrigin(
        { audience, isRsc: false },
        {
          BACKEND_ORIGIN: 'https://backend.example.com',
        },
      )
      const response = await origin.fetch(new Request('https://voucha.ai/api/v1/posts'))

      expect(response.headers.get('cache-control')).toBe(
        `public, max-age=${ttl}, stale-while-revalidate=${Number(ttl) * 2}, stale-if-error=86400`,
      )
      expect(response.headers.get('content-security-policy')).toBeNull()
      expect(response.headers.get('set-cookie')).toBeNull()
    },
  )

  it('never serves an expired RSS feed while it fetches a new one', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(new Response('<rss/>', { headers: { 'cache-control': 'public' } })),
    ) as unknown as typeof fetch
    const origin = buildOrigin(
      { audience: 'static', isRsc: false },
      { BACKEND_ORIGIN: 'https://backend.example.com' },
    )
    const response = await origin.fetch(new Request('https://voucha.ai/rss/posts'))
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=300, stale-while-revalidate=0, stale-if-error=86400',
    )
  })

  it('keeps the anonymous fill probe inside the cache RPC', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async request => {
      expect(new Request(request).headers.has('x-voucha-internal-fill-probe')).toBe(false)
      return new Response('ok')
    })
    try {
      const origin = buildOrigin(
        { audience: 'anon', isRsc: false },
        { BACKEND_ORIGIN: 'https://backend.example.com' },
      )
      const response = await origin.fetch(
        new Request('https://voucha.ai/api/v1/countries', {
          headers: { 'x-voucha-internal-fill-probe': 'test-probe' },
        }),
      )
      expect(response.headers.get('x-voucha-internal-fill-probe')).toBe('test-probe')
    } finally {
      spy.mockRestore()
    }
  })
})
