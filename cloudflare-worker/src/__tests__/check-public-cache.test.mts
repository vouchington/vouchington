import { describe, expect, it, vi } from 'vitest'
import metadata from '../../package.json' with { type: 'json' }
import { checkPublicCache } from '../../scripts/sample-public-cache.mts'
import { cacheResult } from '../cache-headers.mts'

describe('deployed cache monitor', () => {
  it.each(['HIT', 'MISS', 'REJECTED', 'BYPASS', 'UNKNOWN', 'ERROR'])(
    'only accepts proven reuse after a cold fill (%s)',
    async outcome => {
      const counts = new Map<string, number>()
      const send = vi.fn<typeof fetch>(async input => {
        const path = new URL(input instanceof Request ? input.url : input).pathname
        const count = counts.get(path) ?? 0
        counts.set(path, count + 1)
        const dropped = count > 0 && outcome === 'ERROR'
        const body = dropped
          ? new ReadableStream({
              pull(controller) {
                controller.error(new DOMException('Body timed out', 'TimeoutError'))
              },
            })
          : 'body'
        return new Response(body, {
          headers: {
            'content-type': path === '/explore' ? 'text/html' : 'application/json',
            'x-voucha-cache': count && outcome === 'BYPASS' ? 'BYPASS' : 'DISPATCHED',
            'x-voucha-cache-result': dropped ? 'HIT' : count ? outcome : 'MISS',
          },
        })
      })
      const samples = await checkPublicCache(new URL('https://example.com'), send)
      expect(samples).toEqual(
        ['explore', 'countries'].map(route => ({
          route,
          first: 'MISS',
          second: outcome,
          passed: outcome === 'HIT',
        })),
      )
      expect(send).toHaveBeenCalledTimes(4)
      expect(counts).toEqual(
        new Map([
          ['/explore', 2],
          ['/api/v1/countries', 2],
        ]),
      )
    },
  )

  it('rejects a private fill and an invalid operator URL', async () => {
    expect(
      cacheResult(new Response(null, { headers: { 'cache-control': 'private' } }), 'probe'),
    ).toBe('REJECTED')
    await expect(checkPublicCache(new URL('https://example.com/private'))).rejects.toThrow(
      'bare HTTPS',
    )
  })

  it('does not count a bot response as public reuse', async () => {
    const samples = await checkPublicCache(
      new URL('https://example.com'),
      async () =>
        new Response(null, {
          headers: { 'content-type': 'text/html', 'x-voucha-bot-tier': 'bot' },
        }),
    )
    expect(samples[0]).toEqual({ route: 'explore', first: 'BOT', second: 'BOT', passed: false })
  })

  it.each([
    [['--help'], 0, 'log', 'Usage', 0],
    [['-h'], 0, 'log', 'Usage', 0],
    [['--version'], 0, 'log', metadata.version, 0],
    [['--unknown'], 1, 'error', '--help', 0],
    [['https://example.com', 'extra'], 1, 'error', '--help', 0],
    [['https://example.com'], 1, 'log', '"second":"ERROR"', 4],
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
