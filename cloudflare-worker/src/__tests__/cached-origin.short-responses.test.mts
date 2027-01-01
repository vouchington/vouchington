import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index.mts'
import { createContext } from '../../test-helpers/src/mock-env.mts'

const placeholder = 'placeholder-secret-at-least-32-chars'
const env = {
  WEB_ORIGIN: 'https://web.example.com',
  BACKEND_ORIGIN: 'https://backend.example.com',
  CACHE_PLACEHOLDER_NONCE: placeholder,
}
const policy = 'public, max-age=30, stale-while-revalidate=0, stale-if-error=0'
const statuses = [404, 410, 301, 302, 307, 308]
const location = '/moved?sort=new&after=abc%2Fdef'
const url = 'https://voucha.ai/missing'

describe('short public responses', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe.each(['anon', 'bot'] as const)('CachedOrigin short responses for %s', audience => {
    async function fill(status: number, headers: HeadersInit, path = url) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status, headers }))
      return createContext(env).exports.CachedOrigin.fetch(new Request(path), {
        props: { audience, isRsc: false },
      })
    }

    it.each(statuses)('limits public HTML %i to 30 seconds without stale reuse', async status => {
      const response = await fill(status, {
        'content-type': 'text/html',
        'cache-control': 'public, max-age=86400, stale-if-error=3600',
      })
      expect(response.status).toBe(status)
      expect(response.headers.get('cache-control')).toBe(policy)
      expect(response.headers.get('cache-tag')).toBe('legal-removal')
    })

    it.each(statuses)('refuses unlabelled or private HTML %i', async status => {
      const headers = { 'content-type': 'text/html' }
      const unlabelled = await fill(status, headers)
      const personal = await fill(status, { ...headers, 'cache-control': 'private' })
      expect(unlabelled.headers.get('cache-control')).toContain('no-store')
      expect(personal.headers.get('cache-control')).toContain('no-store')
    })

    it.each(statuses)('requires explicit public permission for API %i', async status => {
      const path = 'https://voucha.ai/api/v1/posts/missing'
      const shared = await fill(status, { 'cache-control': 'public' }, path)
      expect(shared.headers.get('cache-control')).toBe(policy)
      const unlabelled = await fill(status, {}, path)
      const personal = await fill(status, { 'cache-control': 'private' }, path)
      expect(unlabelled.headers.get('cache-control')).toContain('no-store')
      expect(personal.headers.get('cache-control')).toContain('no-store')
    })

    it.each([
      ['set-cookie', 'session=private'],
      ['vary', '*'],
      ['cache-control', 'public, private'],
      ['cache-control', 'public, no-cache'],
      ['cache-control', 'public, no-store'],
    ] as const)('refuses a 404 with %s %s', async (name, value) => {
      const response = await fill(404, { 'cache-control': 'public', [name]: value })
      expect(response.headers.get('cache-control')).toContain('no-store')
    })

    it.each([303, 401, 403, 429, 451, 500, 502, 503, 599])(
      'refuses even a public %i',
      async status => {
        const response = await fill(status, { 'cache-control': 'public' })
        expect(response.headers.get('cache-control')).toContain('no-store')
      },
    )
  })

  describe('gateway delivery', () => {
    it.each([301, 302, 307, 308])('returns %i without following Location', async status => {
      const origin = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        expect(new Request(input, init).redirect).toBe('manual')
        return new Response(null, { status, headers: { location, 'cache-control': 'public' } })
      })
      const response = await worker.fetch(new Request(url), env, createContext(env))
      expect(origin).toHaveBeenCalledTimes(1)
      expect(response.status).toBe(status)
      expect(response.headers.get('location')).toBe(location)
    })

    it('rewrites a stored HTML 404 with a fresh CSP nonce on each serve', async () => {
      const context = createContext(env)
      const origin = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(`<script nonce="${placeholder}"></script>`, {
          status: 404,
          headers: { 'content-type': 'text/html', 'cache-control': 'public' },
        }),
      )
      const stored = await context.exports.CachedOrigin.fetch(new Request(url), {
        props: { audience: 'anon', isRsc: false },
      })
      expect(stored.headers.get('cache-control')).toBe(policy)
      vi.spyOn(context.exports.CachedOrigin, 'fetch').mockImplementation(async () => stored.clone())
      const serve = async () => {
        const response = await worker.fetch(new Request(url), env, context)
        expect(response.status).toBe(404)
        const html = await response.text()
        expect(html).not.toContain(placeholder)
        const nonce = html.match(/nonce="([^"]+)"/)?.[1]
        expect(nonce).toBeTruthy()
        expect(response.headers.get('content-security-policy')).toContain(`'nonce-${nonce}'`)
        return nonce
      }
      expect(await serve()).not.toBe(await serve())
      expect(origin).toHaveBeenCalledTimes(1)
    })
  })
})
