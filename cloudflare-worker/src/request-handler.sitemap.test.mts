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
})
