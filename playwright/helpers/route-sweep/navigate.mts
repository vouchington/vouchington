import { expect, type Page, type Response } from '@playwright/test'
import { findDuplicateApiRequests, requireTestValue } from '@vouchington/playwright'
import { navigateTo, waitForBelowFoldHydration } from '../hydration.mts'
import type { RouteSweepPersona } from './catalog.mts'
import { observeNavigation } from './navigation-diagnostics.mts'
import { ServerApiRequests } from './server-api-requests.mts'

// Key by path or exact path and query. Each reason must name the issue removing the repeat.
const KNOWN_SERVER_DUPLICATES: Readonly<Record<string, `${string} #${number}`>> = {}

export interface ResolvedSweepRoute {
  pattern: string
  path: string
}

export async function navigateAndCheckServerRequests(
  page: Page,
  persona: RouteSweepPersona,
  { path, pattern }: ResolvedSweepRoute,
): Promise<void> {
  const requests = new ServerApiRequests()
  requests.enable()
  // Keep the final main-frame response across redirects, matching the browser check.
  const documents: Response[] = []
  const onResponse = (response: Response) => {
    if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
      documents.push(response)
    }
  }
  page.on('response', onResponse)
  const diagnostics = observeNavigation(page)
  try {
    await navigateTo(page, path)
  } catch (err) {
    const snapshot = await diagnostics.snapshot()
    throw new Error(`[${persona}] ${pattern}: navigation failed ${JSON.stringify(snapshot)}`, {
      cause: err,
    })
  } finally {
    diagnostics.stop()
    page.off('response', onResponse)
  }
  const document = requireTestValue(documents.at(-1), 'Missing route sweep document')
  // Streaming server components can still issue requests after the shell commits.
  await document.finished()
  if (persona === 'signed-out') {
    // A boundary flushed before its content leaves a placeholder in the document, and by then
    // the status is already 200.
    expect(
      (await document.text()).match(/<template id="B:|<meta[^>]+http-equiv="refresh"/g) ?? [],
      `[${persona}] ${path}: a signed-out document must not stream; keep its Suspense boundaries behind SessionSuspense`,
    ).toStrictEqual([])
  }
  const id = requireTestValue(document.headers()['x-request-id'], 'Missing Worker request ID')
  const recorded = requests.take(id)
  // A warm layout can render without a send. The member plans page always reads
  // the live catalog, so it also checks the outbound hook and ID propagation.
  if (persona === 'member' && pattern === '/plans') {
    expect(recorded, 'Missing server API trace for the membership catalog').toContainEqual({
      method: 'GET',
      url: '/api/v1/memberships/plans',
    })
  }
  expect(
    findDuplicateApiRequests(recorded, KNOWN_SERVER_DUPLICATES),
    `[${persona}] ${path}: the server render sent the same API request more than once`,
  ).toStrictEqual([])

  if (pattern === '/card/[id]/latest') {
    // A streamed list can arrive after the shell. One row cannot expose a per-row fetch.
    await expect(page.getByTestId('news-item-actions-row').nth(1)).toBeVisible()
    await waitForBelowFoldHydration(page)
  }
}
