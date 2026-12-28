import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import metadata from '../../package.json' with { type: 'json' }
import { checkPublicCache } from '../../scripts/sample-public-cache.mts'
import { cacheResult } from '../cache-headers.mts'

describe('deployed cache monitor', () => {
  it.each([
    ['--help', 0, 'Usage'],
    ['-h', 0, 'Usage'],
    ['--version', 0, metadata.version],
    ['--unknown', 1, '--help'],
  ] as const)('handles %s before interpreting the origin', (flag, status, expected) => {
    const script = fileURLToPath(new URL('../../scripts/check-public-cache.mts', import.meta.url))
    const run = spawnSync(process.execPath, [script, flag], { encoding: 'utf8', timeout: 5000 })
    expect(run.status).toBe(status)
    expect(status ? run.stderr : run.stdout).toContain(expected)
  })

  it.each(['HIT', 'MISS', 'REJECTED', 'BYPASS', 'UNKNOWN'])(
    'only accepts proven reuse after a cold fill (%s)',
    async outcome => {
      const counts = new Map<string, number>()
      const send = vi.fn<typeof fetch>(async input => {
        const path = new URL(input instanceof Request ? input.url : input).pathname
        const count = counts.get(path) ?? 0
        counts.set(path, count + 1)
        return new Response('body', {
          headers: {
            'content-type': path === '/explore' ? 'text/html' : 'application/json',
            'x-voucha-cache': count && outcome === 'BYPASS' ? 'BYPASS' : 'DISPATCHED',
            'x-voucha-cache-result': count ? outcome : 'MISS',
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

  it('reports failed samples and exits unsuccessfully on an origin error', async () => {
    const previous = process.exitCode ?? 0
    const output = vi.spyOn(console, 'log').mockReturnValue(undefined)
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))
    const args = process.argv
    process.argv = ['node', 'check-public-cache.mts', 'https://example.com']
    try {
      await import('../../scripts/check-public-cache.mts')
      expect(output).toHaveBeenCalledWith(expect.stringContaining('"second":"ERROR"'))
      expect(process.exitCode).toBe(1)
    } finally {
      process.exitCode = previous
      process.argv = args
      output.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})
