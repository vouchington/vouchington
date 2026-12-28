import { describe, expect, it, vi } from 'vitest'
import { checkPublicCache } from '../../scripts/check-public-cache.mts'

describe('deployed cache monitor', () => {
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
            'content-type': path === '/' ? 'text/html' : 'application/json',
            'x-voucha-cache': count && outcome === 'BYPASS' ? 'BYPASS' : 'DISPATCHED',
            'x-voucha-cache-result': count ? outcome : 'MISS',
          },
        })
      })
      const samples = await checkPublicCache(new URL('https://example.com'), send)
      expect(samples).toEqual(
        ['home', 'countries'].map(route => ({
          route,
          first: 'MISS',
          second: outcome,
          passed: outcome === 'HIT',
        })),
      )
      expect(send).toHaveBeenCalledTimes(4)
    },
  )
})
