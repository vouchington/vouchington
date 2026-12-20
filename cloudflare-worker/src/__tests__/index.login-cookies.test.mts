import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configuredSessionKeys } from '../../test-helpers/session-keys.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import worker from '../index.mts'
import type { Env } from '../types.mts'

describe('worker login response', () => {
  beforeEach(() => {
    setupMemoryCaches()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreGlobals()
  })

  it('keeps only the origin session cookies on a cookie-less login', async () => {
    const env: Env = {
      ...configuredSessionKeys,
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }
    const origin = Response.json({ ok: true })
    origin.headers.append('set-cookie', 'dt=origin-device; Path=/; Secure; HttpOnly')
    origin.headers.append('set-cookie', 'st=origin-session; Path=/; Secure; HttpOnly')
    const expected = origin.headers.getSetCookie()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(origin)

    const response = await worker.fetch(
      new Request('https://voucha.ai/api/v1/auth/email-address/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://voucha.ai',
          'user-agent': 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36',
        },
        body: '{}',
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(200)
    const cookies = response.headers.getSetCookie()
    expect(cookies.map(cookie => cookie.split('=')[0])).toEqual(['dt', 'st'])
    expect(cookies).toEqual(expected)
  })
})
