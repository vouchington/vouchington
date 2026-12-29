import { describe, expect, it } from 'vitest'
import { decideCacheDispatch } from './cache-dispatch-decision.mts'

describe('signed-out API cache dispatch', () => {
  it.each([
    ['web', 'web', true],
    ['swift', 'ios', false],
    ['dotnet', 'windows', false],
  ] as const)(
    'checks the %s transport before sharing a public list',
    (client, platform, eligible) => {
      const url = new URL('https://voucha.ai/api/v1/posts?post_types=experience')
      const request = new Request(url, {
        headers: {
          'x-voucha-client': client,
          'x-voucha-platform': platform,
          'x-voucha-app-version': '1.0.0',
        },
      })
      const decision = decideCacheDispatch({
        request,
        url,
        target: 'backend',
        env: {
          BACKEND_ORIGIN: 'https://backend.example.com',
          WEB_ORIGIN: 'https://web.example.com',
        },
        botTier: null,
        deviceToken: null,
        sessionToken: null,
        isAuthenticated: false,
        hasFeatureFlagOverrideCookie: false,
      })
      expect(decision.canDispatchToCache).toBe(eligible)
    },
  )
})

describe('signed-out home fills', () => {
  it.each([
    [{}, true],
    [{ authorization: 'Basic Z2F0ZTprZXk=' }, true],
    [{ authorization: 'Bearer private' }, false],
    [{ rsc: '1' }, false],
    [{ accept: 'text/x-component' }, false],
  ] as const)('checks home credentials and representation (%#)', (headers, eligible) => {
    const url = new URL('https://voucha.ai/')
    const decision = decideCacheDispatch({
      request: new Request(url, { headers }),
      url,
      target: 'web',
      env: { CACHE_PLACEHOLDER_NONCE: 'placeholder-secret-at-least-32-chars' },
      botTier: null,
      deviceToken: null,
      sessionToken: null,
      isAuthenticated: false,
      hasFeatureFlagOverrideCookie: false,
    })
    expect(decision.canDispatchToCache).toBe(eligible)
  })
})
