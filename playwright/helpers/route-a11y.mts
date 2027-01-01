import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { DESKTOP_VIEWPORT } from '@vouchington/playwright'
import { navigateTo } from './hydration.mts'
import { assertRouteMargins } from './route-sweep/layout-invariants.mts'
import { assertPhoneSidebarAccessible, assertPopupsAccessible } from './route-a11y-popups.mts'
import {
  assertBreadcrumbTrail,
  discoverAppRoutePatterns,
  isRoutePath,
  ROUTE_SWEEP_MOBILE_VIEWPORT,
  ROUTE_SWEEP_WIDE_VIEWPORT,
  routeA11yCoverage,
  type RouteA11yViewer,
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

// Pages open to everyone with the global seed are checked at both widths, because both viewers load them.
const VIEWPORTS = {
  'signed-out': DESKTOP_VIEWPORT,
  administrator: ROUTE_SWEEP_MOBILE_VIEWPORT,
} as const satisfies Record<RouteA11yViewer, { width: number; height: number }>

// The header and sidebar are the same on every page, so one page per viewer opens their menus.
const SHELL_PATTERNS = {
  'signed-out': '/plans',
  administrator: '/my/privacy',
} as const satisfies Record<RouteA11yViewer, string>

interface RouteA11yRoute {
  pattern: string
  path: string
}

/**
 * The pages the viewer can open with the global seed. An administrator stands in for all signed-in
 * viewers, because they see the most controls. route-a11y-seeded.spec.mts opens the pages that need
 * a record of their own.
 */
export function routeA11yRoutes(
  viewer: RouteA11yViewer,
  patterns: readonly string[] = discoverAppRoutePatterns(),
): RouteA11yRoute[] {
  return patterns.flatMap(pattern => {
    const coverage = routeA11yCoverage(pattern)
    if (coverage.kind !== 'checked' || !coverage.viewers.includes(viewer)) return []
    return [{ pattern, path: coverage.path }]
  })
}

const PERSONAL_PAGES = /^\/(?:my|feed|messages)(?:\/|$)/
const PEOPLE_PAGES = /^\/(?:communities|user|users|admin)(?:\/|$)/

/** Splits the signed-in pages over spec files, because CI gives each file to a single shard. */
export function signedInRouteGroup(pattern: string): 'personal' | 'people' | 'content' {
  if (PERSONAL_PAGES.test(pattern)) return 'personal'
  return PEOPLE_PAGES.test(pattern) ? 'people' : 'content'
}

/**
 * Checks a page with every rule in the light theme, then its menus and dialogs, then its colors in
 * the dark theme.
 */
export async function assertNoA11yViolations(
  page: Page,
  route: RouteA11yRoute,
  viewer: RouteA11yViewer,
) {
  const { path } = route
  await page.addInitScript(() => localStorage.setItem('theme', 'light'))
  await page.setViewportSize(VIEWPORTS[viewer])
  await navigateTo(page, path)
  await assertPageOpened(page, route)
  await assertBreadcrumbTrail(page, { pattern: route.pattern, label: path })
  // A color caught halfway through a transition or an opening menu fails the contrast rule.
  await page.addStyleTag({
    content: '*, ::before, ::after { transition: none !important; animation: none !important; }',
  })
  const html = page.locator('html')
  await expect(html).not.toHaveClass(/\bdark\b/)
  const light = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  expectNoViolations(light.violations, `${path} (light theme)`)
  const includeShell = route.pattern === SHELL_PATTERNS[viewer]
  const popupOptions = { path, tags: AXE_TAGS, includeShell, expectNoViolations }
  await assertPopupsAccessible(page, popupOptions)
  if (includeShell && viewer === 'administrator') {
    await assertPhoneSidebarAccessible(page, popupOptions)
  }
  // The route sweep has no administrator, so this is where staff pages have their margins checked.
  // It runs late because some of them load their tables after opening.
  if (viewer === 'administrator') {
    await assertRouteMargins(page, route, '320px')
    await page.setViewportSize(ROUTE_SWEEP_WIDE_VIEWPORT)
    await assertRouteMargins(page, route, `${ROUTE_SWEEP_WIDE_VIEWPORT.width}px`)
    await page.setViewportSize(VIEWPORTS[viewer])
  }

  await html.evaluate(element => element.classList.add('dark'))
  const dark = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
  expectNoViolations(dark.violations, `${path} (dark theme)`)
}

/** The not-found and error pages, and the target of a redirect, would hide a page that did not open. */
async function assertPageOpened(page: Page, { path, pattern }: RouteA11yRoute) {
  // The offline page is the one page that is meant to show the status layout.
  await expect(
    page.getByTestId('status-page-title'),
    `${path} does not open for this viewer`,
  ).toHaveCount(path === '/offline' ? 1 : 0)
  await expect(page.getByTestId('error-page'), `${path} shows an error`).toHaveCount(0)
  // A landing page keeps its public /@name address, which is not its route.
  await expect(page, `${path} redirects to another page`).toHaveURL(
    ({ pathname }) => pathname === path || isRoutePath(pathname, pattern),
  )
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
