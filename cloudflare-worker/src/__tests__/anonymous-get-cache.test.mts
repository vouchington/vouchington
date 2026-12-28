import { describe, expect, it } from 'vitest'
import anonymous from '../../../backend/api/statement-anonymous.json' with { type: 'json' }
import { decideCacheDispatch } from '../cache-dispatch-decision.mts'
import { getRouteTarget } from '../routing.mts'

// Origin eligibility is checked against the real response in route-statement-budget.test.mts.
// A new Worker bypass can defeat those headers before the request ever reaches CachedOrigin.
const routes = Object.entries(anonymous).flatMap(([route, entry]) =>
  'exempt' in entry ? [] : [{ route, bypass: 'workerBypass' in entry }],
)

describe('anonymous GET dispatch', () => {
  it.each(routes)('$route', ({ route, bypass }) => {
    const url = new URL(route.slice(4), 'https://voucha.ai')
    const target = getRouteTarget(url.pathname)
    expect(target).toBe('backend')
    const { canDispatchToCache } = decideCacheDispatch({
      url,
      request: new Request(url),
      target,
      env: {},
      botTier: null,
      isAuthenticated: false,
      hasFeatureFlagOverrideCookie: false,
      deviceToken: null,
      sessionToken: null,
    })
    expect(canDispatchToCache).toBe(!bypass)
  })
})
