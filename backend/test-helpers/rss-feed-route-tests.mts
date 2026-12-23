import { beforeAll, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import type { PrivateUser } from '../services/users/types.mts'
import { createTestApiKey } from './api-keys.mts'

/** Shared RSS feed route cases. Call from a literal `describe` after the route module import. */
export function registerRssFeedRouteTests(
  path: '/rss/news' | '/rss/posts',
  keyLabel: string,
  params: readonly string[],
): { freshKey: () => Promise<string> } {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  async function freshKey() {
    const result = await createTestApiKey(
      user.id,
      'rss',
      `${keyLabel} ${Math.random().toString(36).slice(2, 8)}`,
      ['rss:read'],
    )
    return result.rawKey
  }

  it('returns 200 with RSS XML for unauthenticated access (no apikey)', async () => {
    const request = createRequest()
    const response = await request.get(path).expect(200)
    expect(response.headers['content-type']).toContain('application/rss+xml')
    expect(response.text).toContain('<?xml')
    expect(response.text).toContain('<rss')
    expect(response.text).toContain('</rss>')
  })

  it('returns 403 for invalid apikey', async () => {
    const request = createRequest()
    await request.get(`${path}?apikey=voucha_rss_invalid_key_invalid`).expect(403)
  })

  it('returns 200 with RSS XML for valid apikey', async () => {
    const rawKey = await freshKey()
    const request = createRequest()
    const response = await request.get(`${path}?apikey=${rawKey}`).expect(200)
    expect(response.headers['content-type']).toContain('application/rss+xml')
    expect(response.text).toContain('<?xml')
    expect(response.text).toContain('<rss')
    expect(response.text).toContain('</rss>')
  })

  it('returns 200 with topics filter', async () => {
    const rawKey = await freshKey()
    const request = createRequest()
    const response = await request.get(`${path}?apikey=${rawKey}&topics=nonexistent`).expect(200)
    expect(response.text).toContain('<rss')
  })

  it('sets private cache and referrer headers when an API key is present', async () => {
    const rawKey = await freshKey()
    const request = createRequest()
    const response = await request.get(`${path}?apikey=${rawKey}`).expect(200)
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect(response.headers['referrer-policy']).toBe('no-referrer')
  })

  it('sets public cache headers for anonymous access', async () => {
    const request = createRequest()
    const response = await request.get(path).expect(200)
    expect(response.headers['cache-control']).toBe('public')
    expect(response.headers['referrer-policy']).toBeUndefined()
  })

  it.each(params)('rejects a repeated %s parameter', async param => {
    await createRequest().get(`${path}?${param}=a&${param}=b`).expect(400)
  })

  it('returns ETag header', async () => {
    const rawKey = await freshKey()
    const request = createRequest()
    const response = await request.get(`${path}?apikey=${rawKey}`).expect(200)
    expect(response.headers['etag']).toMatch(/^"[A-Za-z0-9_-]+"$/)
  })

  return { freshKey }
}
