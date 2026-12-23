import { EXACT_ROUTE_SECTIONS, ROUTE_SECTIONS, SIGNED_OUT_DEFAULT_ROUTES } from './route-sections'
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

export function getActiveIntent(pathname: string, signedOut = false): NavIntentId | null {
  const entry = findRouteEntry(pathname)
  if (!entry || (signedOut && SIGNED_OUT_DEFAULT_ROUTES.has(entry))) return DEFAULT_SECTION
  return EXACT_ROUTE_SECTIONS.get(entry) ?? ROUTE_SECTIONS.get(entry) ?? DEFAULT_SECTION
}
