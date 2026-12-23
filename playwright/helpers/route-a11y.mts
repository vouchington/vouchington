import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { DESKTOP_VIEWPORT } from 'vouchington-tooling/playwright'
import { navigateTo } from './hydration.mts'
import {
  classifyAppRoutePattern,
  discoverAppRoutePatterns,
  ROUTE_SWEEP_MOBILE_VIEWPORT,
  SEEDED_ROUTE_SWEEP_DEFAULTS,
} from './route-sweep/index.mts'

const AXE_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
  // Not WCAG failures, but screen reader users move by heading and by landmark.
  'best-practice',
]

type RouteA11yViewer = 'signed-out' | 'administrator'

// Pages open to everyone are checked at both widths, because both viewers load them.
const VIEWPORTS = {
  'signed-out': DESKTOP_VIEWPORT,
  administrator: ROUTE_SWEEP_MOBILE_VIEWPORT,
} as const satisfies Record<RouteA11yViewer, { width: number; height: number }>

interface RouteA11yRoute {
  pattern: string
  path: string
}

const FIXTURES = {
  ...SEEDED_ROUTE_SWEEP_DEFAULTS,
  communitySlug: SEEDED_ROUTE_SWEEP_DEFAULTS.popularCommunitySlug,
  editableDiscussionId: SEEDED_ROUTE_SWEEP_DEFAULTS.discussionId,
}

/**
 * Every page in web/app that the viewer can open with seeded data. An administrator stands in for
 * all signed-in viewers, because they see the most controls.
 */
export function routeA11yRoutes(
  viewer: RouteA11yViewer,
  patterns: readonly string[] = discoverAppRoutePatterns(),
): RouteA11yRoute[] {
  return patterns.map(classifyAppRoutePattern).flatMap(route => {
    const { pattern } = route
    if (route.kind === 'admin-only') {
      // Their dynamic pages have no seeded record to open.
      return viewer === 'administrator' && !pattern.includes('[')
        ? [{ pattern, path: pattern }]
        : []
    }
    if (route.kind !== 'sweep') return []
    const isVisible = viewer === 'administrator' || route.personas.includes('signed-out')
    return isVisible ? [{ pattern, path: route.resolve(FIXTURES) }] : []
  })
}

const PERSONAL_PAGES = /^\/(?:my|feed|messages)(?:\/|$)/
const PEOPLE_PAGES = /^\/(?:communities|user|users|admin)(?:\/|$)/

/** Splits the signed-in pages over spec files, because CI gives each file to a single shard. */
export function signedInRouteGroup(pattern: string): 'personal' | 'people' | 'content' {
  if (PERSONAL_PAGES.test(pattern)) return 'personal'
  return PEOPLE_PAGES.test(pattern) ? 'people' : 'content'
}

/** Checks a page with every rule in the light theme, then its colors in the dark theme. */
export async function assertNoA11yViolations(page: Page, path: string, viewer: RouteA11yViewer) {
  await page.addInitScript(() => localStorage.setItem('theme', 'light'))
  await page.setViewportSize(VIEWPORTS[viewer])
  await navigateTo(page, path)
  // A color caught halfway through a transition fails the contrast rule.
  await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important; }' })
  const html = page.locator('html')
  await expect(html).not.toHaveClass(/\bdark\b/)
  const light = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  expectNoViolations(light.violations, `${path} (light theme)`)

  await html.evaluate(element => element.classList.add('dark'))
  const dark = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
  expectNoViolations(dark.violations, `${path} (dark theme)`)
}

type Violations = Awaited<ReturnType<AxeBuilder['analyze']>>['violations']

function expectNoViolations(violations: Violations, name: string) {
  expect(
    violations.map(({ id, help, nodes }) => ({
      id,
      help,
      elements: nodes.slice(0, 5).map(node => node.html.slice(0, 200)),
    })),
    `${name} has accessibility violations`,
  ).toStrictEqual([])
}
