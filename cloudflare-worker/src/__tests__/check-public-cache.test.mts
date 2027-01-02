import { describe, expect, it, vi } from 'vitest'
import metadata from '../../package.json' with { type: 'json' }
import { checkPublicCache, findStagingReview } from '../../scripts/sample-public-cache.mts'
import { cacheResult } from '../cache-headers.mts'

describe('staging review discovery', () => {
  it('samples the returned review slug for both audiences without including it in reports', async () => {
    const slug = await findStagingReview(async () =>
      Response.json({ posts: { first: { post_type: 'review', slug: 'private-slug' } } }),
    )
    const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
    const samples = await checkPublicCache(new URL('https://staging.voucha.ai'), send, slug)
    expect(
      send.mock.calls.filter(
        ([url]) => url instanceof URL && url.pathname === '/review/private-slug',
      ),
    ).toHaveLength(4)
    expect(
      samples.filter(sample => sample.route === 'review').map(sample => sample.audience),
    ).toEqual(['anon', 'bot'])
    expect(JSON.stringify(samples)).not.toContain('private-slug')
  })

  it.each([
    ['empty list', () => Response.json({ posts: {} })],
    ['missing posts', () => Response.json({})],
    [
      'another type',
      () => Response.json({ posts: { first: { post_type: 'discussion', slug: 'news' } } }),
    ],
    [
      'invalid segment',
      () => Response.json({ posts: { first: { post_type: 'review', slug: '../login' } } }),
    ],
    ['gate error', () => new Response('private', { status: 403 })],
    [
      'malformed response',
      () => new Response('private', { headers: { 'content-type': 'application/json' } }),
    ],
  ] as const)('skips discovery on %s', async (_reason, response) => {
    expect(await findStagingReview(async () => response())).toBeNull()
  })
})

describe('deployed cache monitor', () => {
  it.each(['HIT', 'MISS', 'REJECTED', 'BYPASS', 'UNKNOWN', 'ERROR'])(
    'only accepts proven reuse after a cold fill (%s)',
    async outcome => {
      const counts = new Map<string, number>()
      const send = vi.fn<typeof fetch>(async (input, init) => {
        const path = new URL(input instanceof Request ? input.url : input).pathname
        const bot = new Headers(init?.headers).get('user-agent')?.includes('bot')
        const key = `${bot ? 'bot' : 'anon'} ${path}`
        const count = counts.get(key) ?? 0
        counts.set(key, count + 1)
        const dropped = count > 0 && outcome === 'ERROR'
        const body = dropped
          ? new ReadableStream({
              pull(controller) {
                controller.error(new DOMException('Body timed out', 'TimeoutError'))
              },
            })
          : 'body'
        const moved = path === '/data-points'
        return new Response(moved && !dropped ? null : body, {
          status: moved ? 308 : path === '/unknown/missing-page' ? 404 : 200,
          headers: {
            ...(moved
              ? { location: 'https://example.com/experiences' }
              : {
                  'content-type': path === '/api/v1/countries' ? 'application/json' : 'text/html',
                }),
            ...(bot ? { 'x-voucha-bot-tier': 'unknown' } : {}),
            'x-voucha-cache': count && outcome === 'BYPASS' ? 'BYPASS' : 'DISPATCHED',
            'x-voucha-cache-result': dropped ? 'HIT' : count ? outcome : 'MISS',
          },
        })
      })
      const samples = await checkPublicCache(new URL('https://example.com'), send)
      expect(samples).toEqual(
        ['explore', 'countries', 'home', 'missing', 'redirect'].flatMap(route =>
          ['anon', 'bot'].map(audience => ({
            audience,
            route,
            first: 'MISS',
            second: outcome,
            passed: outcome === 'HIT',
          })),
        ),
      )
      expect(send).toHaveBeenCalledTimes(20)
      expect(counts).toEqual(
        new Map([
          ['anon /explore', 2],
          ['bot /explore', 2],
          ['anon /api/v1/countries', 2],
          ['bot /api/v1/countries', 2],
          ['anon /', 2],
          ['bot /', 2],
          ['anon /unknown/missing-page', 2],
          ['bot /unknown/missing-page', 2],
          ['anon /data-points', 2],
          ['bot /data-points', 2],
        ]),
      )
    },
  )

  it.each([
    ['missing', 200, ''],
    ['missing', 401, ''],
    ['redirect', 401, '/experiences'],
    ['redirect', 307, '/experiences'],
    ['redirect', 308, '/login'],
    ['redirect', 308, 'https://private.example/experiences'],
    ['redirect', 308, ''],
  ] as const)('rejects %s with status %i and Location %s', async (route, status, location) => {
    const samples = await checkPublicCache(
      new URL('https://example.com'),
      async () =>
        new Response(null, {
          status,
          headers: { location, 'content-type': 'text/html', 'x-voucha-cache-result': 'HIT' },
        }),
    )
    expect(
      samples.find(sample => sample.route === route && sample.audience === 'anon'),
    ).toMatchObject({
      first: 'ERROR',
      second: 'ERROR',
      passed: false,
    })
    expect(JSON.stringify(samples)).not.toContain('private.example')
  })

  it('rejects a private fill and an invalid operator URL', async () => {
    expect(
      cacheResult(new Response(null, { headers: { 'cache-control': 'private' } }), 'probe'),
    ).toBe('REJECTED')
    await expect(checkPublicCache(new URL('https://example.com/private'))).rejects.toThrow(
      'bare HTTPS',
    )
  })

  it('rejects visitor hits when the bot user agent is unrecognized', async () => {
    const samples = await checkPublicCache(
      new URL('https://example.com'),
      async () =>
        new Response(null, {
          headers: { 'content-type': 'text/html', 'x-voucha-cache-result': 'HIT' },
        }),
    )
    expect(
      samples.find(sample => sample.route === 'home' && sample.audience === 'bot'),
    ).toMatchObject({ second: 'WRONG_AUDIENCE', passed: false })
  })

  it('does not count a bot response as public reuse', async () => {
    const samples = await checkPublicCache(
      new URL('https://example.com'),
      async () =>
        new Response(null, {
          headers: { 'content-type': 'text/html', 'x-voucha-bot-tier': 'unknown' },
        }),
    )
    expect(samples[0]).toEqual({
      route: 'explore',
      audience: 'anon',
      first: 'WRONG_AUDIENCE',
      second: 'WRONG_AUDIENCE',
      passed: false,
    })
  })

  it.each([
    [['--help'], 0, 'log', 'Usage', 0],
    [['-h'], 0, 'log', 'Usage', 0],
    [['--version'], 0, 'log', metadata.version, 0],
    [['--unknown'], 1, 'error', '--help', 0],
    [['https://example.com', 'extra'], 1, 'error', '--help', 0],
    [['https://example.com'], 1, 'log', '"second":"ERROR"', 20],
  ] as const)(
    'reports the result and exit status for %j',
    async (argv, status, stream, expected, requests) => {
      vi.resetModules()
      const previous = process.exitCode ?? 0
      const output = vi.spyOn(console, stream).mockReturnValue(undefined)
      const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
      vi.stubGlobal('fetch', send)
      const args = process.argv
      process.argv = ['node', 'check-public-cache.mts', ...argv]
      process.exitCode = 0
      try {
        await import('../../scripts/check-public-cache.mts')
        expect(output).toHaveBeenCalledWith(expect.stringContaining(expected))
        expect(process.exitCode).toBe(status)
        expect(send).toHaveBeenCalledTimes(requests)
      } finally {
        process.exitCode = previous
        process.argv = args
        output.mockRestore()
        vi.unstubAllGlobals()
      }
    },
  )
})
