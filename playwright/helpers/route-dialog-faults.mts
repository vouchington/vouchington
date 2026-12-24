import type { Page, Route } from '@playwright/test'

export interface NavigationFault {
  /** Requests the fault has answered or held, so a test can prove it fired. */
  hits(): number
  clear(): Promise<void>
}

/** `stalled` never answers, so the request stays open until the fault is cleared. */
export type NavigationFaultKind = 'aborted' | 'unavailable' | 'stalled'

/**
 * Breaks the request a route-backed dialog makes to load another record, whether it is a Server
 * Function call or a route transition. Page loads, prefetches and API requests are left alone.
 */
export async function breakDialogStep(
  page: Page,
  pathname: string,
  kind: NavigationFaultKind,
): Promise<NavigationFault> {
  const held: Route[] = []
  let hits = 0
  const matches = (url: URL) => url.pathname === pathname
  const handler = async (route: Route) => {
    if (!isDialogStep(route.request().headers())) return route.fallback()
    hits++
    // 'aborted' is the one failure the browser error monitor treats as expected.
    if (kind === 'aborted') return route.abort('aborted')
    if (kind === 'unavailable') return route.fulfill({ status: 503, body: 'Unavailable' })
    held.push(route)
  }
  await page.route(matches, handler)
  return {
    hits: () => hits,
    async clear() {
      await page.unroute(matches, handler)
      await Promise.all(held.splice(0).map(route => route.abort('aborted')))
    },
  }
}

function isDialogStep(headers: Record<string, string>): boolean {
  if (headers['next-action']) return true
  return (
    !!headers.rsc && !headers['next-router-prefetch'] && !headers['next-router-segment-prefetch']
  )
}
