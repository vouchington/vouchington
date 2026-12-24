import { navigateAndCheckServerRequests, type ResolvedSweepRoute } from './navigate.mts'
import { test } from '../test.mts'
import {
  expect,
  type ConsoleMessage,
  type Frame,
  type Page,
  type Request,
  type Response,
} from '@playwright/test'
import { DESKTOP_VIEWPORT } from '@vouchington/playwright'
import { SHORT_WAIT_TIMEOUT_MS } from '../timeouts.mts'
import { KNOWN_NARROW_OVERFLOW_BUG_PATTERNS, KNOWN_BARE_TITLE_BUG_PATTERNS } from './aliases.mts'
import { ROUTE_SWEEP_MOBILE_VIEWPORT, type RouteSweepPersona } from './catalog.mts'
import { PageLoadApiRequests } from './duplicate-api-requests.mts'
import { assertRouteLayout } from './layout-invariants.mts'

/**
 * Narrow allowlist for known local-only browser noise.
 * Suppresses ONLY local-image ERR_BLOCKED_BY_ORB noise (requiring both conditions).
 * Never allow 401 errors or application console.error messages.
 */
const LOCAL_IMAGE_URL_PATTERN = /localhost:\d+\/images\//i
const ORB_ERROR_PATTERN = /ERR_BLOCKED_BY_ORB/i

export function isAllowedLocalNoiseConsoleError(messageText: string, locationUrl = ''): boolean {
  const combined = locationUrl ? `${messageText} ${locationUrl}` : messageText
  return LOCAL_IMAGE_URL_PATTERN.test(combined) && ORB_ERROR_PATTERN.test(combined)
}

export function isPageSpecificTitle(title: string): boolean {
  const trimmed = title.trim()
  return trimmed.length > 0 && trimmed.toLowerCase() !== 'vouchington'
}

interface RouteSweepBuffers {
  appConsoleErrors: string[]
  loadApiRequests: PageLoadApiRequests
  myApiRequests: string[]
  unauthorizedResponses: string[]
}

async function assertSingleRoute(
  page: Page,
  persona: RouteSweepPersona,
  route: ResolvedSweepRoute,
  forbidMyApi: boolean,
  buffers: RouteSweepBuffers,
): Promise<void> {
  buffers.appConsoleErrors.length = 0
  buffers.myApiRequests.length = 0
  buffers.unauthorizedResponses.length = 0
  buffers.loadApiRequests.arm()

  await page.setViewportSize(DESKTOP_VIEWPORT)
  await navigateAndCheckServerRequests(page, persona, route)

  await expect(
    page.locator('main'),
    `[${persona}] ${route.path} (desktop): expected exactly one <main>`,
  ).toHaveCount(1)

  if (!KNOWN_BARE_TITLE_BUG_PATTERNS[route.pattern]) {
    const desktopTitle = await page.title()
    expect(
      isPageSpecificTitle(desktopTitle),
      `[${persona}] ${route.path} (desktop): expected page-specific <title>, got ${JSON.stringify(desktopTitle)}`,
    ).toBe(true)
  }

  // The load ends here; the 320px resize below may remount components and refetch.
  expect(
    buffers.loadApiRequests.stop(),
    `[${persona}] ${route.path}: the load sent the same API request more than once; fetch shared data once (server render or a shared store) or allow-list it in KNOWN_DUPLICATE_API_REQUESTS`,
  ).toStrictEqual([])

  await assertRouteLayout(page, `[${persona}] ${route.path} (desktop)`, route.pattern)

  await page.setViewportSize(ROUTE_SWEEP_MOBILE_VIEWPORT)
  await expect(
    page.locator('main'),
    `[${persona}] ${route.path} (320px): expected exactly one <main>`,
  ).toHaveCount(1)

  if (!KNOWN_NARROW_OVERFLOW_BUG_PATTERNS[route.pattern]) {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const scrollWidth = document.documentElement.scrollWidth
            const innerWidth = window.innerWidth
            if (scrollWidth <= innerWidth) return 'ok'
            const offenders: string[] = []
            for (const el of document.querySelectorAll('*')) {
              const rect = el.getBoundingClientRect()
              if (rect.right > innerWidth + 1) {
                const tag = el.tagName.toLowerCase()
                const pw = el.getAttribute('data-pw')
                const id = el.id ? `#${el.id}` : ''
                const cls =
                  typeof el.className === 'string'
                    ? el.className.trim().split(/\s+/).slice(0, 3).join('.')
                    : ''
                offenders.push(
                  `${tag}${id}${pw ? `[data-pw=${pw}]` : ''}${cls ? `.${cls}` : ''}@${Math.round(rect.right)}`,
                )
                if (offenders.length >= 5) break
              }
            }
            return `scrollWidth=${scrollWidth} > innerWidth=${innerWidth}; offenders=[${offenders.join(', ')}]`
          }),
        {
          message: `[${persona}] ${route.path} (320px): horizontal overflow detected`,
          timeout: SHORT_WAIT_TIMEOUT_MS,
          intervals: [50, 100],
        },
      )
      .toBe('ok')
  }

  await assertRouteLayout(page, `[${persona}] ${route.path} (320px)`, route.pattern)

  expect(
    buffers.appConsoleErrors,
    `[${persona}] ${route.path}: unexpected console.error(s)`,
  ).toStrictEqual([])

  if (forbidMyApi) {
    expect(
      buffers.myApiRequests,
      `[${persona}] ${route.path}: signed-out page requested /api/v1/my/*`,
    ).toStrictEqual([])
    expect(
      buffers.unauthorizedResponses,
      `[${persona}] ${route.path}: signed-out page received 401 response(s)`,
    ).toStrictEqual([])
  }
}

export async function assertRouteSweepBatch(
  page: Page,
  persona: RouteSweepPersona,
  routes: readonly ResolvedSweepRoute[],
): Promise<void> {
  const forbidMyApi = persona === 'signed-out'
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('Route sweep needs a baseURL to tell app API requests apart')
  const buffers: RouteSweepBuffers = {
    appConsoleErrors: [],
    loadApiRequests: new PageLoadApiRequests(new URL(baseURL).origin),
    myApiRequests: [],
    unauthorizedResponses: [],
  }

  const onConsole = (message: ConsoleMessage) => {
    if (message.type() !== 'error') return
    const text = message.text()
    const locationUrl = message.location().url
    if (!isAllowedLocalNoiseConsoleError(text, locationUrl)) {
      buffers.appConsoleErrors.push(text)
    }
  }
  const onRequest = (request: Request) => {
    const isMainFrameNavigation =
      request.isNavigationRequest() && request.frame() === page.mainFrame()
    buffers.loadApiRequests.record(request.method(), request.url(), isMainFrameNavigation)
    if (!forbidMyApi) return
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/v1/my/')) {
      buffers.myApiRequests.push(`${request.method()} ${pathname}`)
    }
  }
  const onFrameNavigated = (frame: Frame) => {
    if (frame === page.mainFrame()) buffers.loadApiRequests.commit()
  }
  const onResponse = (response: Response) => {
    if (!forbidMyApi) return
    if (response.status() === 401) {
      buffers.unauthorizedResponses.push(`${response.status()} ${new URL(response.url()).pathname}`)
    }
  }

  page.on('console', onConsole)
  page.on('request', onRequest)
  page.on('framenavigated', onFrameNavigated)
  page.on('response', onResponse)

  try {
    await routes.reduce(async (previous, route) => {
      await previous
      await assertSingleRoute(page, persona, route, forbidMyApi, buffers)
    }, Promise.resolve())
  } finally {
    page.off('console', onConsole)
    page.off('request', onRequest)
    page.off('framenavigated', onFrameNavigated)
    page.off('response', onResponse)
  }
}
