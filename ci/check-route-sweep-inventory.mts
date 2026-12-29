import {
  KNOWN_NARROW_OVERFLOW_BUG_PATTERNS,
  KNOWN_BARE_TITLE_BUG_PATTERNS,
} from '../playwright/helpers/route-sweep/aliases.mts'
import {
  routesWithoutA11yCheck,
  staleA11yEntries,
} from '../playwright/helpers/route-sweep/a11y-coverage.mts'
import {
  classifyAppRoutePattern,
  isPageFile,
  pageFileToRoutePattern,
} from '../playwright/helpers/route-sweep/discover.mts'
import { nestedLinksWithoutParent } from '../playwright/helpers/route-sweep/nested-links.mts'
import { SEEDED_ROUTE_SWEEP_FIXTURES } from '../playwright/helpers/route-sweep/seeded-fixtures.mts'
import { basename } from 'node:path'
import { SWEEP_PARTS, sweepSpecName } from '../playwright/helpers/route-sweep/catalog.mts'
import { trackedFiles } from './tracked-files.mts'

export function checkSweepSpecs(names: readonly string[]): string[] {
  const missing = new Set(SWEEP_PARTS.map(sweepSpecName))
  const seen = new Set<string>()
  const violations: string[] = []
  for (const name of names) {
    if (seen.has(name)) violations.push(`Duplicate route sweep spec: ${name}`)
    else if (!missing.delete(name)) violations.push(`Unexpected route sweep spec: ${name}`)
    seen.add(name)
  }
  for (const name of missing) violations.push(`Missing route sweep spec: ${name}`)
  return violations
}

export function checkRouteSweepInventory(root: string): string[] {
  const appRoot = 'web/app/'
  const patterns = new Set<string>()
  for (const path of trackedFiles(root, [appRoot])) {
    if (isPageFile(path)) {
      patterns.add(pageFileToRoutePattern(path.slice(appRoot.length)))
    }
  }
  if (patterns.size <= 100) return ['Expected more than 100 tracked App Router page routes']
  const specs = trackedFiles(root, [':(glob)playwright/tests/**/routes/route-sweep-*.spec.mts'])
  const violations = checkSweepSpecs(specs.map(path => basename(path)))
  for (const pattern of patterns) {
    const route = classifyAppRoutePattern(pattern)
    if (route.kind !== 'sweep') continue
    const url = route.resolve(SEEDED_ROUTE_SWEEP_FIXTURES)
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
  for (const pattern of routesWithoutA11yCheck([...patterns])) {
    violations.push(
      `No axe check opens ${pattern}: register it in playwright/helpers/route-sweep/a11y-coverage.mts, or give the reason there`,
    )
  }
  for (const pattern of staleA11yEntries([...patterns])) {
    violations.push(`The axe coverage list names missing route ${pattern}`)
  }
  return violations
}
