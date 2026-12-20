// @vitest-environment node

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canViewUserFollowList } from './follow-list-access'
import { serverApi } from './instance'

const { mockCookies, mockHeaders, mockFetch } = vi.hoisted(() => ({
  mockCookies: vi.fn<VitestLooseMock>(),
  mockHeaders: vi.fn<VitestLooseMock>(),
  mockFetch: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/headers'), () => ({
  cookies: mockCookies,
  headers: mockHeaders,
}))

vi.stubGlobal('fetch', mockFetch)

describe('request', () => {
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  describe('ServerRequest', () => {
    beforeEach(() => {
      mockCookies.mockReset()
      mockHeaders.mockReset()
      mockFetch.mockReset()
      mockHeaders.mockResolvedValue(new Headers())
      mockCookies.mockResolvedValue({
        get: (name: string) => {
          if (name === 'dt') return { value: 'device-token' }
          if (name === 'st') return { value: 'session-token' }
          return undefined
        },
      })
      mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))
      vi.stubEnv('CF_WORKER_SECRET', 'test-worker-secret')
      vi.stubEnv('API_BASE_URL', 'http://localhost:2900')
      vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://localhost:2900')
    })

    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it('checks the requested follow list with the viewer cookies and no cache', async () => {
      mockFetch.mockResolvedValueOnce(new Response(null, { status: 200 }))
      await expect(canViewUserFollowList('a/b', 'followers')).resolves.toBe(true)
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:2900/api/v1/users/a%2Fb/users/followers',
        expect.objectContaining({
          method: 'HEAD',
          signal: expect.any(AbortSignal),
          cache: 'no-store',
          headers: expect.objectContaining({ Cookie: 'dt=device-token; st=session-token' }),
        }),
      )
      mockFetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
      await expect(canViewUserFollowList('alice', 'following')).resolves.toBe(false)
      mockFetch.mockResolvedValueOnce(new Response(null, { status: 500 }))
      await expect(canViewUserFollowList('alice', 'following')).rejects.toThrow(
        'Unable to check user collection access (500)',
      )
    })

    it('propagates an access timeout without authorizing the list', async () => {
      const timeout = new DOMException('Access check timed out', 'TimeoutError')
      mockFetch.mockRejectedValueOnce(timeout)
      await expect(canViewUserFollowList('alice', 'followers')).rejects.toBe(timeout)
      expect(mockFetch).toHaveBeenCalledTimes(1)
    })

    it('forwards CF_WORKER_SECRET and auth cookies to backend-origin requests', async () => {
      const request = serverApi

      await request.request('/api/v1/auth/me')

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({
        'x-cf-worker-secret': 'test-worker-secret',
        'x-voucha-app-version': 'development',
        'x-voucha-client': 'web',
        'x-voucha-platform': 'web',
        Cookie: 'dt=device-token; st=session-token',
      })
      expect((init.headers as Record<string, string>)['x-request-id']).toBeUndefined()
    })

    it('strips caller JA4 while preserving the original user agent for SSR binding', async () => {
      mockHeaders.mockResolvedValue(
        new Headers({
          'user-agent': 'Original browser',
          'x-voucha-client-ja4': 'forged-from-page',
        }),
      )
      await serverApi.request('/api/v1/auth/me', {
        headers: { 'X-Voucha-Client-Ja4': 'forged-override' },
      })
      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      const forwarded = new Headers(init.headers)
      expect(forwarded.get('user-agent')).toBe('Original browser')
      expect(forwarded.get('x-voucha-client-ja4')).toBeNull()
      expect(forwarded.get('x-cf-worker-secret')).toBe('test-worker-secret')
    })

    it('disables fetch caching when auth cookies are forwarded', async () => {
      const request = serverApi

      await request.request('/api/v1/posts/post-1')

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.cache).toBe('no-store')
    })

    it('disables fetch caching for unauthenticated server API requests', async () => {
      mockCookies.mockResolvedValue({
        get: () => undefined,
      })
      const request = serverApi

      await request.request('/api/v1/posts/post-1')

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.cache).toBe('no-store')
    })

    it('forwards safe feature flag cookies', async () => {
      mockCookies.mockResolvedValue({
        get: (name: string) => {
          if (name === 'dt') return { value: 'device-token' }
          if (name === 'st') return { value: 'session-token' }
          if (name === 'ff') return { value: 'eyJtZW1iZXJzaGlwcyI6dHJ1ZX0=' }
          return undefined
        },
      })
      const request = serverApi

      await request.request('/api/v1/feature-flags')

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({
        Cookie: 'dt=device-token; st=session-token; ff=eyJtZW1iZXJzaGlwcyI6dHJ1ZX0=',
      })
    })

    it('sends a cookie-free global flag read with its scoped kind', async () => {
      const request = serverApi

      await request.get('/api/v1/feature-flags', {
        headers: { Cookie: '', 'x-voucha-request-kind': 'global-feature-flags' },
      })

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({
        Cookie: '',
        'x-voucha-request-kind': 'global-feature-flags',
        'x-cf-worker-secret': 'test-worker-secret',
        'x-voucha-client': 'web',
      })
    })

    it('drops unsafe feature flag cookies', async () => {
      mockCookies.mockResolvedValue({
        get: (name: string) => {
          if (name === 'dt') return { value: 'device-token' }
          if (name === 'st') return { value: 'session-token' }
          if (name === 'ff') return { value: 'not-valid-base64!!!' }
          return undefined
        },
      })
      const request = serverApi

      await request.request('/api/v1/feature-flags')

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({
        Cookie: 'dt=device-token; st=session-token',
      })
    })

    it('forwards inbound x-request-id from Next.js headers to backend fetch', async () => {
      mockHeaders.mockResolvedValue(new Headers({ 'x-request-id': 'test-request-id-123' }))
      const request = serverApi

      await request.request('/api/v1/auth/me')

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect((init.headers as Record<string, string>)['x-request-id']).toBe('test-request-id-123')
    })

    it('forwards only trusted inbound client IP headers to backend fetches', async () => {
      mockHeaders.mockResolvedValue(
        new Headers({ 'cf-connecting-ip': '203.0.113.4', 'x-forwarded-for': '203.0.113.4' }),
      )
      const request = serverApi

      await request.request('/api/v1/auth/me', {
        headers: { 'x-forwarded-for': 'attacker-supplied' },
      })

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({
        'cf-connecting-ip': '203.0.113.4',
        'x-forwarded-for': '203.0.113.4',
      })
    })

    it('uses the deployed git commit as the web app version', async () => {
      vi.stubEnv('NEXT_PUBLIC_GIT_COMMIT', 'web-release')
      const request = serverApi

      await request.request('/api/v1/auth/me')

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({ 'x-voucha-app-version': 'web-release' })
    })

    it('does not allow per-call headers to override web client identity', async () => {
      const request = serverApi

      await request.request('/api/v1/auth/me', {
        headers: {
          'x-voucha-app-version': 'spoofed',
          'x-voucha-client': 'swift',
          'x-voucha-platform': 'ios',
        },
      })

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.headers).toMatchObject({
        'x-voucha-app-version': 'development',
        'x-voucha-client': 'web',
        'x-voucha-platform': 'web',
      })
    })

    it.each(['x-voucha-bot-score', 'X-Voucha-Bot-Score'])(
      'strips private Worker metadata from caller header %s',
      async headerName => {
        const request = serverApi

        await request.post('/api/v1/posts', {}, { headers: { [headerName]: '7' } })

        const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
        expect(
          Object.keys(init.headers as Record<string, string>).find(
            name => name.toLowerCase() === 'x-voucha-bot-score',
          ),
        ).toBeUndefined()
      },
    )

    it('per-call x-request-id header override wins over inbound request id', async () => {
      mockHeaders.mockResolvedValue(new Headers({ 'x-request-id': 'inbound-id' }))
      const request = serverApi

      await request.request('/api/v1/auth/me', {
        headers: { 'x-request-id': 'override-id' },
      })

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect((init.headers as Record<string, string>)['x-request-id']).toBe('override-id')
    })

    it('missing request scope (headers() throws) does not throw and omits x-request-id', async () => {
      mockHeaders.mockRejectedValue(new Error('headers() called outside request scope'))
      const request = serverApi

      await request.request('/api/v1/auth/me')

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect((init.headers as Record<string, string>)['x-request-id']).toBeUndefined()
    })
  })
})
