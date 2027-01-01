import { describe, expect, it } from 'vitest'
import {
  discoverAppRoutePatterns,
  hasNoBreadcrumbs,
  PAGES_WITHOUT_BREADCRUMBS,
} from '../route-sweep/index.mts'

describe('pages without breadcrumbs', () => {
  it('lists only pages that exist', () => {
    const patterns = new Set(discoverAppRoutePatterns())
    const stale = Object.keys(PAGES_WITHOUT_BREADCRUMBS).filter(pattern => !patterns.has(pattern))
    expect(stale).toStrictEqual([])
  })

  it('exempts a page that redirected to one of them', () => {
    expect(hasNoBreadcrumbs('/feed/news', '/login')).toBe(true)
    expect(hasNoBreadcrumbs('/landing/[idOrUsername]', '/@someone')).toBe(true)
  })

  it('exempts no page below or beside them', () => {
    expect(hasNoBreadcrumbs('/feed/referral-links', '/feed/referral-links')).toBe(false)
    expect(
      hasNoBreadcrumbs(
        '/landing/[idOrUsername]/[slug]/analytics',
        '/landing/someone/page/analytics',
      ),
    ).toBe(false)
  })
})
