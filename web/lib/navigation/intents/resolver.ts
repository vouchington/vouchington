import { getIntentById } from './intent-landing'
import { EXACT_ROUTE_SECTIONS, ROUTE_SECTIONS } from './route-sections'
import type { NavIntentId } from './types'

/** The sidebar shown on pages that have no section. */
const DEFAULT_SECTION: NavIntentId = 'news'

/** The `route-sections` entry that covers `pathname`: itself, else its closest listed parent. */
export function findRouteEntry(pathname: string): string | undefined {
  if (EXACT_ROUTE_SECTIONS.has(pathname)) return pathname
  let path = pathname
  while (path) {
    if (ROUTE_SECTIONS.has(path)) return path
    path = path.slice(0, path.lastIndexOf('/'))
  }
  return undefined
}

/** A signed-out visitor gets the default in place of a section that needs an account. */
export function getActiveIntent(pathname: string, signedOut = false): NavIntentId | null {
  const entry = findRouteEntry(pathname)
  if (!entry) return DEFAULT_SECTION
  const section = EXACT_ROUTE_SECTIONS.get(entry) ?? ROUTE_SECTIONS.get(entry) ?? DEFAULT_SECTION
  return signedOut && getIntentById(section)?.requiresAuth ? DEFAULT_SECTION : section
}
