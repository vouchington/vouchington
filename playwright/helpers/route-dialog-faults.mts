import type { Page, Route } from '@playwright/test'

export interface NavigationFault {
  /** Requests the fault has answered or held, so a test can prove it fired. */
  hits(): number
  clear(): Promise<void>
}

/** `stalled` never answers, so the request stays open until the fault is cleared. */
export type NavigationFaultKind = 'aborted' | 'unavailable' | 'stalled'

// Only the first article read fails. A retry can finish while that request is still held.
export async function breakDialogStep(
  page: Page,
  itemId: string,
  kind: NavigationFaultKind,
): Promise<NavigationFault> {
  const held: Route[] = []
  let hits = 0
  const matches = (url: URL) => url.pathname === `/api/v1/rss-feed-items/${itemId}`
  const handler = async (route: Route) => {
    if (hits || route.request().method() !== 'GET') return route.fallback()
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
