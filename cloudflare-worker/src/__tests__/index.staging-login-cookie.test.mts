import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../index.mts'
import { STAGING_AUTHORIZATION_HEADER } from '../basic-auth.mts'
import { STAGING_LOGIN_COOKIE_NAME } from '../staging-login-cookie.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import type { Env } from '../types.mts'

const CREDENTIAL = 'fake-user:fake-password'
const BASIC = `Basic ${btoa(CREDENTIAL)}`
const env: Env = {
  BACKEND_ORIGIN: 'https://backend.example.com',
  WEB_ORIGIN: 'https://web.example.com',
  BASIC_AUTH_CREDENTIALS: CREDENTIAL,
}
let fetchSpy: ReturnType<typeof vi.fn<VitestLooseMock>>

const send = (
  path: string,
  headers: Record<string, string> = {},
  requestEnv: Env = env,
  context = createContext(requestEnv),
  method = 'GET',
) =>
  worker.fetch(
    new Request(`https://staging.voucha.ai${path}`, {
      method,
      headers: { 'cf-connecting-ip': '192.0.2.1', ...headers },
    }),
    requestEnv,
    context,
  )

const navigate = (path: string, headers: Record<string, string> = {}, requestEnv?: Env) =>
  send(path, { authorization: BASIC, 'sec-fetch-mode': 'navigate', ...headers }, requestEnv)

const loginSetCookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter(cookie => cookie.startsWith(`${STAGING_LOGIN_COOKIE_NAME}=`))

/** Logs in once and returns the `name=value` pair a browser would send back. */
const logIn = async () => {
  const pair = loginSetCookies(await navigate('/about'))[0]!.split(';')[0]!
  fetchSpy.mockClear()
  return pair
}

const originRequest = () => fetchSpy.mock.calls[0]![0] as Request

describe('remembered staging login', () => {
  beforeEach(() => {
    setupMemoryCaches()
    fetchSpy = vi.fn<VitestLooseMock>(() => Promise.resolve(new Response('ok')))
    globalThis.fetch = fetchSpy as unknown as typeof fetch
  })

  afterEach(() => {
    restoreGlobals()
    vi.restoreAllMocks()
  })

  it('accepts the cookie in place of credentials for pages and API requests', async () => {
    const cookie = await logIn()

    for (const path of ['/about', '/api/v1/posts']) {
      expect((await send(path, { cookie })).status).toBe(200)
    }
  })

  it('keeps the login cookie response private and keeps the origin cookies', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response('ok', {
        headers: [
          ['cache-control', 'public, max-age=60'],
          ['set-cookie', 'first=1'],
          ['set-cookie', 'second=2'],
        ],
      }),
    )

    const response = await navigate('/about')

    expect(response.headers.getSetCookie()).toEqual(expect.arrayContaining(['first=1', 'second=2']))
    expect(loginSetCookies(response)).toHaveLength(1)
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0, must-revalidate')
    expect(response.headers.get('cdn-cache-control')).toBe('no-store')
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store')
  })

  it.each([
    ['a request that is not a navigation', { authorization: BASIC }],
    ['a script request', { authorization: BASIC, 'sec-fetch-mode': 'cors' }],
    [
      'a secondary-header login',
      {
        authorization: 'Bearer fake-token',
        [STAGING_AUTHORIZATION_HEADER]: BASIC,
        'sec-fetch-mode': 'navigate',
      },
    ],
  ] as const)('sets no cookie for %s', async (_label, headers) => {
    const response = await send('/api/v1/posts', headers)

    expect(response.status).toBe(200)
    expect(loginSetCookies(response)).toEqual([])
  })

  it('sets a cookie again only when the one sent is no longer valid', async () => {
    const cookie = await logIn()

    expect(loginSetCookies(await navigate('/about', { cookie }))).toEqual([])
    const replaced = await navigate('/about', { cookie: `${STAGING_LOGIN_COOKIE_NAME}=stale` })
    expect(loginSetCookies(replaced)).toHaveLength(1)
  })

  it.each([
    ['wrong Basic credentials', { authorization: `Basic ${btoa('fake-user:wrong')}` }],
    ['a Bearer token', { authorization: 'Bearer fake-token' }],
    ['the secondary header', { [STAGING_AUTHORIZATION_HEADER]: BASIC }],
  ] as const)('ignores a valid cookie beside %s', async (_label, headers) => {
    const cookie = await logIn()

    const response = await send('/api/v1/posts', { cookie, ...headers })

    expect(response.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('ends the cookie when the credential that logged in is removed', async () => {
    const cookie = await logIn()

    const rotating = { ...env, BASIC_AUTH_CREDENTIALS: `new-user:fake-new,${CREDENTIAL}` }
    expect((await send('/about', { cookie }, rotating)).status).toBe(200)
    const rotated = { ...env, BASIC_AUTH_CREDENTIALS: 'new-user:fake-new' }
    expect((await send('/about', { cookie }, rotated)).status).toBe(401)
  })

  it('rejects a cookie while the credential list is malformed', async () => {
    const cookie = await logIn()
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const malformed = { ...env, BASIC_AUTH_CREDENTIALS: `${CREDENTIAL},broken` }
    const response = await send('/about', { cookie }, malformed)

    expect(response.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rate limits before looking at a cookie or credential', async () => {
    const cookie = await logIn()
    const limit = vi.fn<VitestLooseMock>(() => Promise.resolve({ success: false }))
    const limited = { ...env, RATE_LIMITER_GET_HEAD: { limit } }
    const verify = vi.spyOn(crypto.subtle, 'verify')
    const sign = vi.spyOn(crypto.subtle, 'sign')

    const remembered = await send('/about', { cookie }, limited)
    const login = await navigate('/about', {}, limited)

    expect([remembered.status, login.status]).toEqual([429, 429])
    expect(limit).toHaveBeenCalledTimes(2)
    expect(verify).not.toHaveBeenCalled()
    expect(sign).not.toHaveBeenCalled()
    expect(loginSetCookies(login)).toEqual([])
  })

  it.each([
    ['GET', '/about'],
    ['POST', '/api/v1/posts'],
  ])('never forwards the cookie to the origin on %s %s', async (method, path) => {
    const cookie = await logIn()

    await send(path, { cookie: `theme=dark; ${cookie}` }, env, createContext(env), method)

    const forwarded = originRequest().headers.get('cookie')
    expect(forwarded).toContain('theme=dark')
    expect(forwarded).not.toContain(STAGING_LOGIN_COOKIE_NAME)
  })

  it('leaves a remembered anonymous request cacheable and out of the cache service', async () => {
    const cookie = await logIn()
    const context = createContext(env)
    const dispatchSpy = vi.spyOn(context.exports.CachedOrigin, 'fetch')

    const response = await send('/api/v1/countries', { cookie }, env, context)

    expect(response.headers.get('x-voucha-cache')).toBe('DISPATCHED')
    expect(dispatchSpy.mock.calls[0]![0].headers.has('cookie')).toBe(false)
    expect(originRequest().headers.has('cookie')).toBe(false)
  })

  it('adds the cookie outside the cache service on a cacheable navigation', async () => {
    const context = createContext(env)
    const dispatchSpy = vi.spyOn(context.exports.CachedOrigin, 'fetch')

    const response = await send(
      '/api/v1/countries',
      { authorization: BASIC, 'sec-fetch-mode': 'navigate' },
      env,
      context,
    )

    const cached = await (dispatchSpy.mock.results[0]!.value as Promise<Response>)
    expect(cached.headers.has('set-cookie')).toBe(false)
    expect(loginSetCookies(response)).toHaveLength(1)
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0, must-revalidate')
  })

  it('never forwards the cookie over a WebSocket', async () => {
    const local: Env = { WEB_ORIGIN: 'http://localhost:3000', DEV_WEBSOCKET_PROXY: 'true' }

    await send(
      '/_next/hmr',
      { upgrade: 'websocket', cookie: `${STAGING_LOGIN_COOKIE_NAME}=fake; theme=dark` },
      local,
    )

    expect(originRequest().headers.get('cookie')).toBe('theme=dark')
  })

  it('neither sets nor forwards the cookie when the gate is off', async () => {
    const open: Env = { ...env, BASIC_AUTH_CREDENTIALS: undefined }

    const response = await navigate('/about', { cookie: `${STAGING_LOGIN_COOKIE_NAME}=fake` }, open)

    expect(loginSetCookies(response)).toEqual([])
    expect(originRequest().headers.get('cookie') ?? '').not.toContain(STAGING_LOGIN_COOKIE_NAME)
  })

  it('leaves exempt paths open and sets no cookie on them', async () => {
    const response = await navigate('/manifest.webmanifest')

    expect(response.status).toBe(200)
    expect(loginSetCookies(response)).toEqual([])
    expect((await send('/manifest.webmanifest')).status).toBe(200)
  })
})
