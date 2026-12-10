import { describe, expect, it, vi } from 'vitest'
import { EDGE_HANDLER_HEADER } from './edge-not-found.mts'
import { fetchInner } from './request-handler.mts'
import type { EdgeExecutionContext, Env } from './types.mts'

const dispatch = vi.fn<() => void>()
const originFetch = vi.fn<() => void>()

describe('fetchInner sitemap routing', () => {
  it.each(['/sitemap/foo', '/sitemaps/not-a-type.xml', '/sitemaps/posts/1.xml'])(
    'answers %s with a 404 at the gateway, before cache dispatch or any origin call',
    async pathname => {
      const env = {
        SITEMAPS_ORIGIN: 'https://sitemaps.invalid',
        CACHED_ORIGIN: { get: dispatch },
      } as unknown as Env
      vi.stubGlobal('fetch', originFetch)
      const response = await fetchInner(
        new Request(`https://example.com${pathname}`),
        env,
        { waitUntil: () => undefined } as unknown as EdgeExecutionContext,
        'request-id',
        null,
        'nonce',
        '',
      )

      expect(response.status).toBe(404)
      expect(response.headers.get(EDGE_HANDLER_HEADER)).toBe('request-handler:sitemaps')
      expect(dispatch).not.toHaveBeenCalled()
      expect(originFetch).not.toHaveBeenCalled()
      vi.unstubAllGlobals()
    },
  )

  it('applies the unknown-bot bucket to an unservable sitemap path', async () => {
    const limit = vi.fn<(input: { key: string }) => Promise<{ success: boolean }>>(
      async ({ key }) => ({ success: !key.startsWith('bot') }),
    )
    const env = {
      SITEMAPS_ORIGIN: 'https://sitemaps.invalid',
      RATE_LIMITER_GET_HEAD: { limit },
    } as unknown as Env
    const send = (botTier: 'unknown' | 'known' | null) =>
      fetchInner(
        new Request('https://example.com/sitemap/foo', {
          headers: { 'cf-connecting-ip': '203.0.113.7' },
        }),
        env,
        { waitUntil: () => undefined } as unknown as EdgeExecutionContext,
        'request-id',
        botTier,
        'nonce',
        '',
      )

    expect((await send('unknown')).status).toBe(429)
    expect((await send('known')).status).toBe(404)
    expect((await send(null)).status).toBe(404)
  })
})
