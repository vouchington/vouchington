import {
  KNOWN_390PX_OVERFLOW_BUG_PATTERNS,
  KNOWN_BARE_TITLE_BUG_PATTERNS,
} from '../playwright/helpers/route-sweep/aliases.mts'
import {
  classifyAppRoutePattern,
  pageFileToRoutePattern,
} from '../playwright/helpers/route-sweep/discover.mts'
import { trackedFiles } from './tracked-files.mts'

export function checkRouteSweepInventory(root: string): string[] {
  const appRoot = 'web/app/'
  const patterns = new Set<string>()
  for (const path of trackedFiles(root, [appRoot])) {
    if (path.endsWith('/page.tsx')) {
      patterns.add(pageFileToRoutePattern(path.slice(appRoot.length)))
    }
  }
  if (patterns.size <= 100) return ['Expected more than 100 tracked App Router page routes']
  for (const pattern of patterns) classifyAppRoutePattern(pattern)

  const violations: string[] = []
  for (const [pattern, issue] of [
    ...Object.entries(KNOWN_BARE_TITLE_BUG_PATTERNS),
    ...Object.entries(KNOWN_390PX_OVERFLOW_BUG_PATTERNS),
  ]) {
    if (!patterns.has(pattern))
      violations.push(`Route sweep deferral refers to missing route ${pattern}`)
    if (!/^vouchington\/vouchington#\d+$/u.test(issue)) {
      violations.push(`Route sweep deferral for ${pattern} needs a Vouchington issue reference`)
    }
  }
  return violations
}
