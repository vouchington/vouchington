import { describe, expect, it } from 'vitest'
import { WORKER_REQUEST_CONFIG } from '../request-config.mts'

describe('WORKER_REQUEST_CONFIG', () => {
  it('keeps sitemaps cached for at most one day so retired generation files remain available', () => {
    expect(WORKER_REQUEST_CONFIG.sitemapCacheTtlSeconds).toBeLessThanOrEqual(86_400)
  })

  it.each(['/favicon.ico', '/robots.txt', '/llms.txt', '/.well-known/security.txt'])(
    'treats %s as a cached static path',
    path => {
      expect(WORKER_REQUEST_CONFIG.staticCachedPaths.has(path)).toBe(true)
    },
  )
})
