import {
  KNOWN_NARROW_OVERFLOW_BUG_PATTERNS,
  KNOWN_BARE_TITLE_BUG_PATTERNS,
} from '../playwright/helpers/route-sweep/aliases.mts'
import { SEEDED_ROUTE_SWEEP_DEFAULTS } from '../playwright/helpers/route-sweep/catalog.mts'
import {
  classifyAppRoutePattern,
  pageFileToRoutePattern,
} from '../playwright/helpers/route-sweep/discover.mts'
import { nestedLinksWithoutParent } from '../playwright/helpers/route-sweep/nested-links.mts'
import { trackedFiles } from './tracked-files.mts'

const routeFixtures = {
  ...SEEDED_ROUTE_SWEEP_DEFAULTS,
  communitySlug: 'route-sweep-sample',
  editableDiscussionId: SEEDED_ROUTE_SWEEP_DEFAULTS.discussionId,
}

export function checkRouteSweepInventory(root: string): string[] {
  const appRoot = 'web/app/'
  const patterns = new Set<string>()
  for (const path of trackedFiles(root, [appRoot])) {
    if (path.endsWith('/page.tsx')) {
      patterns.add(pageFileToRoutePattern(path.slice(appRoot.length)))
    }
  }
  if (patterns.size <= 100) return ['Expected more than 100 tracked App Router page routes']
  const violations: string[] = []
  for (const pattern of patterns) {
    const route = classifyAppRoutePattern(pattern)
    if (route.kind !== 'sweep') continue
    const url = route.resolve(routeFixtures)
    if (!url.startsWith('/') || url.includes('[') || url.includes(']')) {
      violations.push(`Route sweep resolver for ${pattern} returned an invalid path: ${url}`)
    }
  }

  for (const [pattern, issue] of [
    ...Object.entries(KNOWN_BARE_TITLE_BUG_PATTERNS),
    ...Object.entries(KNOWN_NARROW_OVERFLOW_BUG_PATTERNS),
  ]) {
    if (!patterns.has(pattern))
      violations.push(`Route sweep deferral refers to missing route ${pattern}`)
    if (!/^vouchington\/vouchington#\d+$/u.test(issue)) {
      violations.push(`Route sweep deferral for ${pattern} needs a Vouchington issue reference`)
    }
  }
  // nested-malformed-links.spec.mts opens these routes, but a PR that only adds a page does not run it.
  for (const pattern of nestedLinksWithoutParent([...patterns])) {
    violations.push(
      `Nested route ${pattern} has no parent address: add one to SEEDED_NESTED_LINK_PARENTS or to the route sweep`,
    )
  }
  return violations
}
