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
