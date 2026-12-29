import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mintUuidv7 as mintUUIDv7 } from '@vouchington/session-jwt'
import { parseCookies } from '@vouchington/edge'
import {
  signDeviceJwt,
  signSessionJwt,
  ensureAnonymousSession,
  EDGE_ANON_SESSION_JWT_ISSUER,
  verifyDeviceJwt,
  verifySessionJwt,
} from '@ts-shared/session-jwt'
import worker from '../index.mts'
import { createSignedDeviceJwt, createSignedSessionJwt } from '../../test-helpers/jwt-fixtures.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import type { Env } from '../types.mts'

// These cover the request-handler.mts hasUnverifiedSessionCookies gate end-to-end (Codex review
// finding on PR #7052): a validly-signed anon `st` (uid: null) is the common state for a
// returning anonymous visitor and must still be cacheable, while an `st` that once claimed a
// real user but now fails edge verification must bypass so web/proxy.ts's cold-refresh-from-`dt`
// path still runs. See auth/jwt.mts's isAuthShapedSessionToken.
describe('worker fetch handler — unverified session cookies gate', () => {
  beforeEach(() => {
    setupMemoryCaches()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    restoreGlobals()
    vi.restoreAllMocks()
  })

  const env: Env = {
    BACKEND_ORIGIN: 'https://backend.example.com',
    WEB_ORIGIN: 'https://web.example.com',
    CACHE_PLACEHOLDER_NONCE: 'test-placeholder-nonce-that-is-at-least-32-characters-long',
  }

  it.each([false, true])(
    'classifies dt-only refresh authority %s without replacing the device cookie',
    async authenticated => {
      const fetchSpy = vi.fn<VitestLooseMock>(() =>
        Promise.resolve(
          new Response('<!doctype html><main>from:web</main>', {
            headers: { 'content-type': 'text/html' },
          }),
        ),
      )
      globalThis.fetch = fetchSpy as unknown as typeof fetch
      const deviceToken = await signDeviceJwt(
        {
          did: mintUUIDv7(),
          ...(authenticated && {
            client: 'web' as const,
            ua_hash: 'a'.repeat(64),
            refresh_uid: mintUUIDv7(),
            refresh_sid: mintUUIDv7(),
          }),
        },
        { expiresIn: '30 days', mode: 'test' },
      )
      const response = await worker.fetch(
        new Request('https://voucha.ai/', { headers: { cookie: `dt=${deviceToken}` } }),
        env,
        createContext(env),
      )
      expect(response.headers.get('x-voucha-cache')).toBe(authenticated ? 'BYPASS' : 'DISPATCHED')
      expect(response.headers.get('set-cookie')).toBeNull()
    },
  )

  it('caches a web HTML request for a validly-signed anon session (st uid: null)', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(
        new Response(
          '<!doctype html><script nonce="test-placeholder-nonce-that-is-at-least-32-characters-long"></script>',
          { headers: { 'content-type': 'text/html' } },
        ),
      ),
    )
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const did = mintUUIDv7()
    const deviceToken = await createSignedDeviceJwt({ did })
    const anonToken = await createSignedSessionJwt({ did, uid: null, sid: mintUUIDv7() })

    const response = await worker.fetch(
      new Request('https://voucha.ai/', {
        headers: { cookie: `dt=${deviceToken}; st=${anonToken}` },
      }),
      env,
      createContext(env),
    )

    expect(response.headers.get('x-voucha-cache')).toBe('DISPATCHED')
  })

  it('caches a web HTML request when st is garbage (no auth claim to lose)', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(
        new Response(
          '<!doctype html><script nonce="test-placeholder-nonce-that-is-at-least-32-characters-long"></script>',
          { headers: { 'content-type': 'text/html' } },
        ),
      ),
    )
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const did = mintUUIDv7()
    const deviceToken = await createSignedDeviceJwt({ did })

    const response = await worker.fetch(
      new Request('https://voucha.ai/', {
        headers: { cookie: `dt=${deviceToken}; st=not-a-real-token` },
      }),
      env,
      createContext(env),
    )

    expect(response.headers.get('x-voucha-cache')).toBe('DISPATCHED')
  })

  const edge = { issuer: EDGE_ANON_SESSION_JWT_ISSUER, mode: 'test' } as const

  async function signedIn() {
    const did = mintUUIDv7()
    const uid = mintUUIDv7()
    const sid = mintUUIDv7()
    const dt = await signDeviceJwt(
      { did, client: 'web', ua_hash: 'a'.repeat(64), refresh_uid: uid, refresh_sid: sid },
      { expiresIn: '30 days', mode: 'test' },
    )
    return { dt, st: await createSignedSessionJwt({ did, uid, sid }) }
  }

  it.each(['missing', 'garbage', 'anonymous mismatch', 'expired device', 'forged device'] as const)(
    'repairs %s cookies in the browser',
    async scenario => {
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('from:web')))
      const { st } = await signedIn()
      const expired = await signDeviceJwt(
        { did: mintUUIDv7() },
        { mode: 'test', expiresIn: new Date(Date.now() - 60000) },
      )
      const device = await createSignedDeviceJwt({ did: mintUUIDv7() })
      const anon = await ensureAnonymousSession({ mode: 'test' })
      const cookies = {
        missing: '',
        garbage: 'dt=bad; st=bad',
        'anonymous mismatch': `dt=${device}; st=${anon.st}`,
        'expired device': `dt=${expired}; st=${st}`,
        'forged device': `dt=${device}bad; st=${st}`,
      }
      const response = await worker.fetch(
        new Request('https://voucha.ai/', { headers: { cookie: cookies[scenario] } }),
        env,
        createContext(env),
      )
      expect(response.headers.get('x-voucha-cache')).toBe(
        scenario.endsWith('device') ? 'BYPASS' : 'DISPATCHED',
      )
      expect(response.headers.getSetCookie().map(value => value.split('=')[0])).toEqual([
        'dt',
        'st',
      ])
    },
  )

  describe.each(['/', '/_next/static/chunks/app.js'])('%s', path => {
    async function send(cookie: string) {
      const fetchSpy = vi.fn<(request: Request) => Promise<Response>>(() =>
        Promise.resolve(new Response('from:web')),
      )
      vi.stubGlobal('fetch', fetchSpy)
      const response = await worker.fetch(
        new Request(`https://voucha.ai${path}`, { headers: { cookie } }),
        env,
        createContext(env),
      )
      return { response, forwarded: fetchSpy.mock.calls[0]![0].headers.get('cookie')! }
    }

    it.each(['edge', 'expired'])('passes a signed-in dt through with an %s st', async issuer => {
      const { dt } = await signedIn()
      const st =
        issuer === 'edge'
          ? (await ensureAnonymousSession(edge)).st
          : await signSessionJwt(
              { did: mintUUIDv7(), sid: mintUUIDv7(), uid: mintUUIDv7(), client: 'web' },
              { mode: 'test', expiresIn: new Date(Date.now() - 60000) },
            )
      const cookie = `dt=${dt}; st=${st}`
      const { response, forwarded } = await send(cookie)
      expect(forwarded).toBe(cookie)
      expect(response.headers.get('x-voucha-cache')).toBe('BYPASS')
      expect(response.headers.getSetCookie()).toEqual([])
    })

    it.each([
      ['new', 'old'],
      ['old', 'new'],
      ['new', 'backend'],
      ['backend', 'new'],
      ['edge', 'new'],
    ] as const)(
      'preserves the browser during sign-in with %s dt and %s st',
      async (device, session) => {
        const pairs = {
          old: await signedIn(),
          new: await signedIn(),
          backend: await ensureAnonymousSession({ mode: 'test' }),
          edge: await ensureAnonymousSession(edge),
        }
        const cookie = `dt=${pairs[device].dt}; st=${pairs[session].st}`
        const { response, forwarded } = await send(cookie)
        expect(response.headers.get('x-voucha-cache')).toBe('BYPASS')
        const cookies = parseCookies(forwarded)
        const dt = await verifyDeviceJwt(cookies.get('dt')!, edge)
        const st = await verifySessionJwt(cookies.get('st')!, edge)
        expect(dt).not.toBeNull()
        expect(st).toMatchObject({ did: dt?.did, uid: null })
        expect(response.headers.getSetCookie()).toEqual([])
      },
    )
  })
})
