import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createStagingLoginSetCookie,
  hasValidStagingLogin,
  STAGING_LOGIN_COOKIE_NAME,
  STAGING_LOGIN_LIFETIME_SECONDS,
  takeStagingLoginCookie,
} from './staging-login-cookie.mts'

const CREDENTIAL = 'fake-user:fake-password'
const CREDENTIALS = new Set([CREDENTIAL])
const NOW = new Date('2030-01-01T00:00:00Z')

const mintValue = async (credential = CREDENTIAL) => {
  const setCookie = await createStagingLoginSetCookie(credential)
  return setCookie.slice(setCookie.indexOf('=') + 1, setCookie.indexOf(';'))
}

const atSecondsFromNow = (seconds: number) => vi.setSystemTime(NOW.getTime() + seconds * 1000)

describe('staging login cookie', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sets a 30-day host-only cookie holding a version, expiry and MAC but no credential', async () => {
    const setCookie = await createStagingLoginSetCookie(CREDENTIAL)
    const [pair, ...attributes] = setCookie.split('; ')

    expect(attributes).toEqual(['Max-Age=2592000', 'Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax'])
    expect(pair).toMatch(/^__Host-vouchington-staging-login=v1\.\d{10}\.[0-9a-f]{64}$/)
    expect(Number(pair!.split('.')[1])).toBe(NOW.getTime() / 1000 + 2_592_000)
    for (const secret of ['fake-user', 'fake-password', btoa(CREDENTIAL)]) {
      expect(setCookie).not.toContain(secret)
    }
  })

  it('expires from the signed value, whatever the browser still holds', async () => {
    const value = await mintValue()

    atSecondsFromNow(STAGING_LOGIN_LIFETIME_SECONDS - 1)
    expect(await hasValidStagingLogin([value], CREDENTIALS)).toBe(true)
    atSecondsFromNow(STAGING_LOGIN_LIFETIME_SECONDS)
    expect(await hasValidStagingLogin([value], CREDENTIALS)).toBe(false)
  })

  it('rejects a correctly signed expiry further ahead than the lifetime', async () => {
    atSecondsFromNow(1)
    const value = await mintValue()

    atSecondsFromNow(0)
    expect(await hasValidStagingLogin([value], CREDENTIALS)).toBe(false)
  })

  it('accepts any configured credential and nothing signed by a removed one', async () => {
    const value = await mintValue()

    expect(await hasValidStagingLogin([value], new Set(['other:fake', CREDENTIAL]))).toBe(true)
    expect(await hasValidStagingLogin([value], new Set(['other:fake']))).toBe(false)
    expect(await hasValidStagingLogin([value], new Set())).toBe(false)
  })

  it.each([
    ['a changed MAC', (value: string) => value.slice(0, -1) + (value.endsWith('0') ? '1' : '0')],
    [
      'a changed expiry',
      (value: string) =>
        value.replace(/\.(\d+)\./, (_, expiry: string) => `.${Number(expiry) - 1}.`),
    ],
    ['another version', (value: string) => value.replace('v1', 'v2')],
    ['a malformed expiry', (value: string) => value.replace(/\.\d+\./, '.1e9.')],
    ['extra length', (value: string) => `${value}0`],
    ['an empty value', () => ''],
  ])('rejects %s', async (_label, tamper) => {
    const value = tamper(await mintValue())

    expect(await hasValidStagingLogin([value], CREDENTIALS)).toBe(false)
  })

  it('rejects a repeated cookie name', async () => {
    const value = await mintValue()

    expect(await hasValidStagingLogin([value, value], CREDENTIALS)).toBe(false)
  })

  it('removes only its own cookie and keeps the other bytes', () => {
    const { request, loginCookies } = takeStagingLoginCookie(
      new Request('https://staging.example.test/', {
        headers: {
          cookie: `a=1;  b="x y" ;${STAGING_LOGIN_COOKIE_NAME}=one; flag;c==2; ${STAGING_LOGIN_COOKIE_NAME}=two`,
        },
      }),
    )

    expect(loginCookies).toEqual(['one', 'two'])
    expect(request.headers.get('cookie')).toBe('a=1;  b="x y" ; flag;c==2')
  })

  it('deletes a cookie header left empty', () => {
    const { request } = takeStagingLoginCookie(
      new Request('https://staging.example.test/', {
        headers: { cookie: `${STAGING_LOGIN_COOKIE_NAME}=one; ` },
      }),
    )

    expect(request.headers.has('cookie')).toBe(false)
  })
})
