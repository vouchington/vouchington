import { describe, expect, it } from 'vitest'
import { dispatchToCachedOrigin } from '../cache-dispatch.mts'

type CacheDispatchInput = Parameters<typeof dispatchToCachedOrigin>[0]
import type { EdgeExecutionContext, Env } from '../types.mts'

const unusedPurge = () => Promise.reject(new Error('purge unexpectedly called in this test'))

const buildContext = (
  fetchImpl: (request: Request) => Promise<Response>,
): EdgeExecutionContext => ({
  waitUntil: () => {},
  exports: { CachedOrigin: { fetch: request => fetchImpl(request), purge: unusedPurge } },
})

const baseInput = (overrides: Partial<CacheDispatchInput> = {}): CacheDispatchInput => ({
  audience: 'anon',
  botTier: null,
  context: buildContext(() => Promise.resolve(new Response('ok'))),
  cspNonce: 'real-per-request-nonce',
  dispatchUrl: new URL('https://voucha.ai/api/v1/posts'),
  edgeSession: { kind: 'anon-passthrough' },
  env: {} as Env,
  ip: null,
  isProduction: false,
  isRsc: false,
  method: 'GET',
  requestId: 'test-request-id',
  target: 'backend',
  ...overrides,
})

describe('dispatchToCachedOrigin Vary restoration', () => {
  it('restores safe tunneled tokens and adds auth dimensions for anonymous backend JSON', async () => {
    const context = buildContext(() =>
      Promise.resolve(
        new Response('ok', {
          headers: {
            vary: 'accept-language, COOKIE',
            'x-voucha-cache-vary': 'Accept-Encoding, Next-Url, cookie',
          },
        }),
      ),
    )

    const response = await dispatchToCachedOrigin(baseInput({ context }))

    expect(response.headers.get('vary')).toBe(
      'accept-language, COOKIE, Accept-Encoding, Next-Url, Authorization',
    )
    expect(response.headers.get('x-voucha-cache-vary')).toBeNull()
  })

  it('adds Cookie, Authorization, and Accept-Language without an origin marker', async () => {
    const response = await dispatchToCachedOrigin(baseInput())

    // Default-locale entries omit ctx.props.lang. A shared cache only sees this
    // header, so Accept-Language has to be present or it reuses that entry.
    expect(response.headers.get('vary')).toBe('Cookie, Authorization, Accept-Language')
  })

  it.each([
    { audience: 'bot' as const, target: 'backend' as const },
    { audience: 'static' as const, target: 'backend' as const },
    { audience: 'anon' as const, target: 'web' as const },
  ])('does not add auth dimensions for $audience $target responses', async overrides => {
    const response = await dispatchToCachedOrigin(baseInput(overrides))

    expect(response.headers.get('vary')).toBeNull()
  })

  it('preserves Vary star and never leaks the internal marker', async () => {
    const context = buildContext(() =>
      Promise.resolve(
        new Response('ok', {
          headers: { vary: '*', 'x-voucha-cache-vary': 'Cookie, Authorization' },
        }),
      ),
    )

    const response = await dispatchToCachedOrigin(baseInput({ context }))

    expect(response.headers.get('vary')).toBe('*')
    expect(response.headers.get('x-voucha-cache-vary')).toBeNull()
  })

  it('drops an invalid internal marker instead of reflecting it to the client', async () => {
    const context = buildContext(() =>
      Promise.resolve(
        new Response('ok', { headers: { 'x-voucha-cache-vary': 'Cookie, X-Smuggled' } }),
      ),
    )

    const response = await dispatchToCachedOrigin(baseInput({ context }))

    expect(response.headers.get('vary')).toBe('Cookie, Authorization, Accept-Language')
    expect(response.headers.get('x-voucha-cache-vary')).toBeNull()
  })

  it('keeps the shared anonymous JSON cacheable while minted cookies make only the outer response no-store', async () => {
    const sharedResponse = new Response('{"posts":[]}', {
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, max-age=30',
        'cdn-cache-control': 'public, max-age=30',
        'cloudflare-cdn-cache-control': 'public, max-age=30',
      },
    })
    const response = await dispatchToCachedOrigin(
      baseInput({
        context: buildContext(() => Promise.resolve(sharedResponse)),
        edgeSession: {
          kind: 'anon-minted',
          dt: 'device-token',
          st: 'session-token',
          mintedDt: true,
          mintedSt: true,
        },
      }),
    )

    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0, must-revalidate')
    expect(response.headers.get('cdn-cache-control')).toBe('no-store')
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store')
    expect(response.headers.get('vary')).toBe('Cookie, Authorization, Accept-Language')
    expect(response.headers.get('set-cookie')).toContain('st=session-token')
    expect(await response.json()).toEqual({ posts: [] })
    expect(sharedResponse.headers.get('cache-control')).toBe('public, max-age=30')
    expect(sharedResponse.headers.get('set-cookie')).toBeNull()
  })

  it('preserves the Worker TTL for anonymous JSON without minted cookies', async () => {
    const response = await dispatchToCachedOrigin(
      baseInput({
        context: buildContext(() =>
          Promise.resolve(
            new Response('{"posts":[]}', {
              headers: {
                'content-type': 'application/json',
                'cache-control': 'public, max-age=30',
              },
            }),
          ),
        ),
      }),
    )

    expect(response.headers.get('cache-control')).toBe('public, max-age=30')
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})

describe('localization validators', () => {
  it.each([
    ['"current"', 304, 'GET'],
    ['"current"', 304, 'HEAD'],
    ['"old", W/"current"', 304, 'GET'],
    ['"changed"', 200, 'GET'],
    [null, 200, 'GET'],
  ] as const)('checks %s for status %i on %s', async (ifNoneMatch, status, method) => {
    const context = buildContext(request => {
      expect(request.headers.has('if-none-match')).toBe(false)
      return Promise.resolve(
        new Response('data', { headers: { etag: '"current"', 'content-length': '4' } }),
      )
    })
    const response = await dispatchToCachedOrigin(
      baseInput({
        context,
        method,
        ifNoneMatch,
        dispatchUrl: new URL('https://voucha.ai/api/v1/localization?consumer=web&locales=en'),
      }),
    )
    expect(response.status).toBe(status)
    expect(response.headers.get('etag')).toBe('"current"')
    expect(response.headers.get('vary')).toContain('Cookie')
    expect(response.headers.get('content-length')).toBe(status === 304 ? null : '4')
    expect(await response.text()).toBe(status === 304 ? '' : 'data')
  })
})

describe('cache probes', () => {
  it.each([
    ['/', 'web', 'text/html', 'anon', 200],
    ['/review/great-card', 'web', 'text/html', 'bot', 200],
    ['/rss/posts', 'backend', 'application/rss+xml', 'static', 200],
    ['/api/v1/countries', 'backend', 'application/json', 'anon', 200],
    ['/unknown/missing-page', 'web', 'text/html', 'anon', 404],
    ['/gone', 'web', 'text/html', 'bot', 410],
    ['/moved', 'web', 'text/plain', 'anon', 301],
    ['/found', 'web', 'text/plain', 'bot', 302],
    ['/temporary', 'web', 'text/plain', 'anon', 307],
    ['/data-points', 'web', 'text/plain', 'bot', 308],
  ] as const)(
    'distinguishes a cached %s response from a new fill without leaking the probe',
    async (path, target, contentType, audience, status) => {
      let stored: Response | undefined
      const context = buildContext(request => {
        const probe = request.headers.get('x-voucha-internal-fill-probe')
        if (!probe) throw new Error('Missing probe')
        stored ??= new Response('sample', {
          status,
          headers: {
            'content-type': contentType,
            'x-voucha-internal-fill-probe': probe,
            'cache-control': 'public, max-age=30',
          },
        })
        return Promise.resolve(stored.clone())
      })
      const input = baseInput({
        context,
        target,
        audience,
        botTier: audience === 'bot' ? 'unknown' : null,
        dispatchUrl: new URL(path, 'https://voucha.ai'),
        env: { CACHE_PLACEHOLDER_NONCE: 'placeholder-secret-safely-over-32-chars' },
      })
      for (const expected of ['MISS', 'HIT']) {
        const response = await dispatchToCachedOrigin(input)
        expect(response.headers.get('x-voucha-cache-result')).toBe(expected)
        expect(response.headers.has('x-voucha-internal-fill-probe')).toBe(false)
        expect(await response.text()).toBe('sample')
      }
    },
  )
})
