import { describe, expect, it } from 'vitest'
import { isNestedRoutePattern, nestedMalformedLink } from '../route-sweep/index.mts'

describe('nested malformed links', () => {
  it('selects only routes with more than one dynamic part', () => {
    expect(isNestedRoutePattern('/card/[id]/tags/[objectType]')).toBe(true)
    expect(isNestedRoutePattern('/card/[id]/news')).toBe(false)
    expect(isNestedRoutePattern('/cards')).toBe(false)
  })

  it('keeps the given or seeded parent and replaces the part after it', () => {
    const parents = { '/landing/[idOrUsername]': '/landing/someone' }

    expect(nestedMalformedLink('/landing/[idOrUsername]/[slug]/analytics', parents, 'bad')).toBe(
      '/landing/someone/bad/analytics',
    )
    expect(nestedMalformedLink('/user/[idOrUsername]/tags/[objectType]', parents, 'bad')).toBe(
      '/user/tests/tags/bad',
    )
  })

  it('refuses a route whose parent has no real address', () => {
    expect(() => nestedMalformedLink('/unknown/[id]/part/[partId]', {}, 'bad')).toThrow(
      'No real address for /unknown/[id]',
    )
  })
})
