import {
  expect,
  type ConsoleMessage,
  type Page,
  type Request,
  type Response,
} from '@playwright/test'
import { DESKTOP_VIEWPORT, navigateTo } from 'vouchington-tooling/playwright'
import { SHORT_WAIT_TIMEOUT_MS } from '../timeouts.mts'
import { ROUTE_SWEEP_MOBILE_VIEWPORT, type RouteSweepPersona } from './catalog.mts'

/**
 * Narrow allowlist for known local-only browser noise.
 * Never allow 401 errors or application console.error messages.
 */
const ALLOWED_LOCAL_CONSOLE_NOISE_PATTERNS: readonly RegExp[] = [
  /localhost:\d+\/images\//i,
  /ERR_BLOCKED_BY_ORB/i,
]

export function isAllowedLocalNoiseConsoleError(messageText: string): boolean {
  return ALLOWED_LOCAL_CONSOLE_NOISE_PATTERNS.some(pattern => pattern.test(messageText))
}

export function isPageSpecificTitle(title: string): boolean {
  const trimmed = title.trim()
  return trimmed.length > 0 && trimmed.toLowerCase() !== 'voucha'
}

export interface SignedOutHygieneCapture {
  myApiRequests: string[]
  unauthorizedResponses: string[]
  unauthorizedConsoleErrors: string[]
  dispose: () => void
}

export function captureSignedOutNetworkAndConsole(page: Page): SignedOutHygieneCapture {
  const myApiRequests: string[] = []
  const unauthorizedResponses: string[] = []
  const unauthorizedConsoleErrors: string[] = []

  const onRequest = (request: Request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/v1/my/')) {
      myApiRequests.push(`${request.method()} ${pathname}`)
    }
  }
  const onResponse = (response: Response) => {
    if (response.status() === 401) {
      unauthorizedResponses.push(`${response.status()} ${new URL(response.url()).pathname}`)
    }
  }
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error' && /\b401\b|unauthorized/i.test(message.text())) {
      unauthorizedConsoleErrors.push(message.text())
    }
  }

  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('console', onConsole)

  return {
    myApiRequests,
    unauthorizedResponses,
    unauthorizedConsoleErrors,
    dispose: () => {
      page.off('request', onRequest)
      page.off('response', onResponse)
      page.off('console', onConsole)
    },
  }
}

interface RouteSweepBuffers {
  appConsoleErrors: string[]
  myApiRequests: string[]
  unauthorizedResponses: string[]
}

async function assertSingleRoute(
  page: Page,
  persona: RouteSweepPersona,
  route: string,
  forbidMyApi: boolean,
  buffers: RouteSweepBuffers,
): Promise<void> {
  buffers.appConsoleErrors.length = 0
  buffers.myApiRequests.length = 0
  buffers.unauthorizedResponses.length = 0

  await page.setViewportSize(DESKTOP_VIEWPORT)
  await navigateTo(page, route)

  await expect(
    page.locator('main'),
    `[${persona}] ${route} (desktop): expected exactly one <main>`,
  ).toHaveCount(1)

  const desktopTitle = await page.title()
  expect(
    isPageSpecificTitle(desktopTitle),
    `[${persona}] ${route} (desktop): expected page-specific <title>, got ${JSON.stringify(desktopTitle)}`,
  ).toBe(true)

  await page.setViewportSize(ROUTE_SWEEP_MOBILE_VIEWPORT)
  await expect(
    page.locator('main'),
    `[${persona}] ${route} (390px): expected exactly one <main>`,
  ).toHaveCount(1)

  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), {
      message: `[${persona}] ${route} (390px): horizontal overflow detected`,
      timeout: SHORT_WAIT_TIMEOUT_MS,
      intervals: [50, 100],
    })
    .toBe(true)

  expect(
    buffers.appConsoleErrors,
    `[${persona}] ${route}: unexpected console.error(s)`,
  ).toStrictEqual([])

  if (forbidMyApi) {
    expect(
      buffers.myApiRequests,
      `[${persona}] ${route}: signed-out page requested /api/v1/my/*`,
    ).toStrictEqual([])
    expect(
      buffers.unauthorizedResponses,
      `[${persona}] ${route}: signed-out page received 401 response(s)`,
    ).toStrictEqual([])
  }
}

export async function assertRouteSweepBatch(
  page: Page,
  persona: RouteSweepPersona,
  routes: readonly string[],
): Promise<void> {
  const forbidMyApi = persona === 'signed-out'
  const buffers: RouteSweepBuffers = {
    appConsoleErrors: [],
    myApiRequests: [],
    unauthorizedResponses: [],
  }

  const onConsole = (message: ConsoleMessage) => {
    if (message.type() !== 'error') return
    const text = message.text()
    if (!isAllowedLocalNoiseConsoleError(text)) {
      buffers.appConsoleErrors.push(text)
    }
  }
  const onRequest = (request: Request) => {
    if (!forbidMyApi) return
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/v1/my/')) {
      buffers.myApiRequests.push(`${request.method()} ${pathname}`)
    }
  }
  const onResponse = (response: Response) => {
    if (!forbidMyApi) return
    if (response.status() === 401) {
      buffers.unauthorizedResponses.push(`${response.status()} ${new URL(response.url()).pathname}`)
    }
  }

  page.on('console', onConsole)
  page.on('request', onRequest)
  page.on('response', onResponse)

  try {
    await routes.reduce(async (previous, route) => {
      await previous
      await assertSingleRoute(page, persona, route, forbidMyApi, buffers)
    }, Promise.resolve())
  } finally {
    page.off('console', onConsole)
    page.off('request', onRequest)
    page.off('response', onResponse)
  }
}
