import { describe, expect, it } from 'vitest'
import {
  buildPersonaSweepPlan,
  chunkItems,
  classifyAppRoutePattern,
  COMMUNITY_OWNER_SETTINGS_PATTERNS,
  discoverAppRoutePatterns,
  isAllowedLocalNoiseConsoleError,
  isPageSpecificTitle,
  KNOWN_390PX_OVERFLOW_BUG_PATTERNS,
  KNOWN_404_CONSOLE_ERROR_BUG_PATTERNS,
  KNOWN_BARE_TITLE_BUG_PATTERNS,
  pageFileToRoutePattern,
  ROUTE_SWEEP_PERSONAS,
  SEEDED_ROUTE_SWEEP_DEFAULTS,
  type RouteSweepFixtures,
} from '../route-sweep/index.mts'

const SAMPLE_FIXTURES: RouteSweepFixtures = {
  ...SEEDED_ROUTE_SWEEP_DEFAULTS,
  communitySlug: 'sweep-community-sample',
  editableDiscussionId: '019c64e6-f720-7001-a001-000000000099',
}

describe('route-sweep helper', () => {
  it('converts Next.js app router page paths into route patterns', () => {
    expect(pageFileToRoutePattern('page.tsx')).toBe('/')
    expect(pageFileToRoutePattern('(posts)/discussions/page.tsx')).toBe('/discussions')
    expect(pageFileToRoutePattern('(communities)/communities/[slug]/settings/page.tsx')).toBe(
      '/communities/[slug]/settings',
    )
  })

  it('classifies every discovered web/app/**/page.tsx route with zero unmapped dynamic routes', () => {
    const patterns = discoverAppRoutePatterns()
    expect(patterns.length).toBeGreaterThan(100)

    const classified = patterns.map(classifyAppRoutePattern)
    expect(classified).toHaveLength(patterns.length)
  })

  it('resolves concrete URLs without dynamic placeholders for all five personas', () => {
    const plan = buildPersonaSweepPlan()

    for (const persona of ROUTE_SWEEP_PERSONAS) {
      const entries = plan[persona]
      expect(entries.length).toBeGreaterThan(0)

      for (const entry of entries) {
        const resolved = entry.resolve(SAMPLE_FIXTURES)
        expect(resolved.startsWith('/')).toBe(true)
        expect(resolved).not.toContain('[')
        expect(resolved).not.toContain(']')
      }
    }

    expect(plan['signed-out'].map(e => e.pattern)).toContain('/')
    expect(plan['signed-out'].map(e => e.pattern)).toContain('/communities')
    expect(plan['signed-out'].map(e => e.pattern)).toContain('/discussions')
    expect(plan.member.map(e => e.pattern)).toContain('/feed/news')
    expect(plan.member.map(e => e.pattern)).toContain('/my/membership')
    expect(plan.plus.map(e => e.pattern)).toContain('/my/membership')
    expect(plan.plus.map(e => e.pattern)).toContain('/discussions/create')
    for (const ownerSetting of COMMUNITY_OWNER_SETTINGS_PATTERNS) {
      expect(plan['community-owner'].map(e => e.pattern)).toContain(ownerSetting)
    }
    expect(plan['site-moderator'].map(e => e.pattern)).toContain('/reports')
    expect(plan['site-moderator'].map(e => e.pattern)).toContain('/copyright/review-queue')
    expect(plan['site-moderator'].map(e => e.pattern)).toContain('/copyright/email-review')
  })

  it('chunks route arrays evenly', () => {
    expect(chunkItems(['a', 'b', 'c', 'd', 'e'], 2)).toStrictEqual([['a', 'b'], ['c', 'd'], ['e']])
  })

  it('validates page-specific titles and rejects bare Voucha', () => {
    expect(isPageSpecificTitle('Discussions | Voucha')).toBe(true)
    expect(isPageSpecificTitle('Voucha')).toBe(false)
    expect(isPageSpecificTitle(' voucha ')).toBe(false)
    expect(isPageSpecificTitle('')).toBe(false)
  })

  it('allow-lists only known local image ORB noise and never 401 or app errors', () => {
    expect(
      isAllowedLocalNoiseConsoleError(
        'Failed to load resource: net::ERR_BLOCKED_BY_ORB http://localhost:3100/images/abc',
      ),
    ).toBe(true)
    expect(
      isAllowedLocalNoiseConsoleError(
        'Failed to load resource: net::ERR_BLOCKED_BY_ORB',
        'http://localhost:3100/images/abc',
      ),
    ).toBe(true)
    expect(
      isAllowedLocalNoiseConsoleError(
        'TypeError: failed to decode http://localhost:3100/images/abc',
      ),
    ).toBe(false)
    expect(
      isAllowedLocalNoiseConsoleError(
        'Failed to load resource: net::ERR_BLOCKED_BY_ORB',
        'https://cdn.example.com/script.js',
      ),
    ).toBe(false)
    expect(
      isAllowedLocalNoiseConsoleError(
        'Failed to load resource: the server responded with a status of 401 (Unauthorized)',
      ),
    ).toBe(false)
    expect(isAllowedLocalNoiseConsoleError('TypeError: Cannot read properties of undefined')).toBe(
      false,
    )
  })

  it('tracks only real discovered route patterns with linked GitHub issues in bug deferrals', () => {
    const discovered = new Set(discoverAppRoutePatterns())
    const deferrals = [
      ...Object.entries(KNOWN_BARE_TITLE_BUG_PATTERNS),
      ...Object.entries(KNOWN_390PX_OVERFLOW_BUG_PATTERNS),
      ...Object.entries(KNOWN_404_CONSOLE_ERROR_BUG_PATTERNS),
    ]
    for (const [pattern, issueRef] of deferrals) {
      expect(discovered.has(pattern)).toBe(true)
      expect(issueRef).toMatch(/^vouchington\/vouchington#\d+$/)
    }
  })
})
