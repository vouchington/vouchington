import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../index.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import type { Env } from '../types.mts'

describe('worker fetch handler — routing and caching', () => {
  beforeEach(() => {
    setupMemoryCaches()
  })

  afterEach(() => {
    restoreGlobals()
    vi.restoreAllMocks()
  })

  it('checks the browser validator after fetching the full anonymous localization response', async () => {
    const env: Env = { BACKEND_ORIGIN: 'https://backend.example.com' }
    const context = createContext(env)
    const etag = '"web-en"'
    const cached = vi.spyOn(context.exports.CachedOrigin, 'fetch').mockResolvedValueOnce(
      new Response('{"locale":"en"}', {
        headers: { etag, vary: 'Accept-Encoding', 'content-type': 'application/json' },
      }),
    )

    const response = await worker.fetch(
      new Request('https://voucha.ai/api/v1/localization?consumer=web&locales=en', {
        headers: { 'If-None-Match': etag },
      }),
      env,
      context,
    )

    expect(cached).toHaveBeenCalledOnce()
    expect(cached.mock.calls[0]![0].headers.has('If-None-Match')).toBe(false)
    expect(response.status).toBe(304)
    expect(response.headers.get('etag')).toBe(etag)
    expect(response.headers.get('vary')).toBe(
      'Accept-Encoding, Cookie, Authorization, Accept-Language',
    )
    expect(await response.text()).toBe('')
  })

  it('routes api traffic to backend and caches anonymous responses', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>((request: Request): Promise<Response> => {
      const url = new URL(request.url)
      return Promise.resolve(new Response(`from:${url.host}`))
    })
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
    }

    const request = new Request('https://voucha.ai/api/v1/posts', {
      headers: {
        cookie: 'dt=anonymous',
      },
    })

    const firstResponse = await worker.fetch(request, env, createContext(env))
    const secondResponse = await worker.fetch(request, env, createContext(env))

    expect(await firstResponse.text()).toBe('from:backend.example.com')
    expect(firstResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(secondResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    // Security headers must be applied even to dispatched (cacheable) responses (added in the outer fetch handler).
    expect(secondResponse.headers.get('x-content-type-options')).toBe('nosniff')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['?topics=books', null],
    ['?topics=books&extra=1', '1'],
    ['?topics=%62ooks', '1'],
  ])('marks RSS cache fills only when normalization changes the URL %s', async (query, marker) => {
    const fetchSpy = vi
      .fn<(request: Request) => Promise<Response>>()
      .mockResolvedValue(new Response('<rss/>'))
    globalThis.fetch = fetchSpy as unknown as typeof fetch
    const env: Env = { BACKEND_ORIGIN: 'https://backend.example.com' }
    await worker.fetch(new Request(`https://voucha.ai/rss/posts${query}`), env, createContext(env))
    const [origin] = fetchSpy.mock.calls[0]!
    expect(origin.url).toBe('https://backend.example.com/rss/posts?topics=books')
    expect(origin.headers.get('x-voucha-rss-normalized')).toBe(marker)
  })

  it('normalizes the canonical dispatch URL so requests differing only by marketing params reach origin identically', async () => {
    // Workers Cache keys the shared entry by (entrypoint, canonical URL, ctx.props) — there is
    // no real platform cache in this mock harness (createContext constructs a fresh CachedOrigin
    // per dispatch and always runs it live), so this asserts the URL-normalization behavior
    // itself rather than a HIT/MISS call count: both requests must reach origin with an
    // identical, tracking-param-stripped, sorted query string.
    const fetchSpy = vi.fn<VitestLooseMock>((request: Request): Promise<Response> => {
      const url = new URL(request.url)
      return Promise.resolve(new Response(`query:${url.search}`))
    })
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const firstResponse = await worker.fetch(
      new Request('https://voucha.ai/api/v1/posts?q=cards&utm_source=newsletter'),
      env,
      createContext(env),
    )
    const secondResponse = await worker.fetch(
      new Request('https://voucha.ai/api/v1/posts?fbclid=abc&q=cards'),
      env,
      createContext(env),
    )

    expect(await firstResponse.text()).toBe('query:?q=cards')
    expect(await secondResponse.text()).toBe('query:?q=cards')
    expect(firstResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(secondResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it('does not cache private backend responses', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(
        new Response('private rss', {
          headers: { 'cache-control': 'private, max-age=300' },
        }),
      ),
    )
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const request = new Request('https://voucha.ai/rss/posts?apikey=secret')

    const firstResponse = await worker.fetch(request, env, createContext(env))
    const secondResponse = await worker.fetch(request, env, createContext(env))

    expect(firstResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(firstResponse.headers.get('no-vary-search')).toBeNull()
    expect(secondResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it.each([
    '/api/v1/my/profile',
    '/api/v1/me/individual',
    '/api/v1/feeds/posts/follow_users',
    '/api/v1/bookmarks/post/abc/save',
    '/api/v1/auth/me',
    '/api/v1/auth/sessions',
    '/api/v1/session',
    '/api/v1/recommended-topics',
    '/api/v1/users/me/topics/viewed',
    '/api/v1/users/me/rss-feeds/viewed',
    '/api/v1/users/me/rss-feed-items/viewed?limit=10',
  ])('bypasses CachedOrigin for private backend route %s', async pathname => {
    const fetchSpy = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(
        new Response('private route', {
          headers: { 'cache-control': 'public, max-age=300' },
        }),
      ),
    )
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }
    const context = createContext(env)
    const dispatchSpy = vi.spyOn(context.exports.CachedOrigin, 'fetch')

    const response = await worker.fetch(new Request(`https://voucha.ai${pathname}`), env, context)

    expect(response.headers.get('x-voucha-cache')).toBe('BYPASS')
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0, must-revalidate')
    expect(response.headers.get('cdn-cache-control')).toBe('no-store')
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store')
    expect(dispatchSpy).not.toHaveBeenCalled()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('fails closed to BYPASS for anonymous web documents when no placeholder nonce is configured', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>(() => Promise.resolve(new Response('from:web')))
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/plans'),
      env,
      createContext(env),
    )

    expect(response.headers.get('x-voucha-cache')).toBe('BYPASS')
    // The old caches.default no-vary-search response header is retired — Workers Cache
    // normalizes the dispatch URL itself through @vouchington/edge, and this branch
    // never dispatches at all (no CACHE_PLACEHOLDER_NONCE configured).
    expect(response.headers.get('no-vary-search')).toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('strips anonymous cookies before populating the shared backend cache', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>((request: Request): Promise<Response> => {
      return Promise.resolve(new Response(request.headers.get('cookie') ?? 'no-cookie'))
    })
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const firstResponse = await worker.fetch(
      new Request('https://voucha.ai/api/v1/posts', {
        headers: { cookie: 'tracking_id=user-a; theme=dark' },
      }),
      env,
      createContext(env),
    )
    const secondResponse = await worker.fetch(
      new Request('https://voucha.ai/api/v1/posts', {
        headers: { cookie: 'tracking_id=user-b; theme=light' },
      }),
      env,
      createContext(env),
    )

    expect(await firstResponse.text()).toBe('no-cookie')
    expect(await secondResponse.text()).toBe('no-cookie')
    expect(firstResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(secondResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it('strips bot cookies before populating the shared backend cache', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>((request: Request): Promise<Response> => {
      return Promise.resolve(new Response(request.headers.get('cookie') ?? 'no-cookie'))
    })
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const firstResponse = await worker.fetch(
      new Request('https://voucha.ai/api/v1/posts', {
        headers: {
          'user-agent': 'ExampleBot/1.0',
          cookie: 'tracking_id=bot-a; preview=one',
        },
      }),
      env,
      createContext(env),
    )
    const secondResponse = await worker.fetch(
      new Request('https://voucha.ai/api/v1/posts', {
        headers: {
          'user-agent': 'ExampleBot/1.0',
          cookie: 'tracking_id=bot-b; preview=two',
        },
      }),
      env,
      createContext(env),
    )

    expect(await firstResponse.text()).toBe('no-cookie')
    expect(await secondResponse.text()).toBe('no-cookie')
    expect(firstResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(secondResponse.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
})
