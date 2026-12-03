import {
  expect,
  test as base,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import {
  runnablePlaywrightTest,
  type RunnablePlaywrightTestInfo as TestInfo,
} from 'vouchington-tooling/playwright-config'
import {
  createBrowserErrorsFixture,
  withMonitoredPage as withBrowserIssueMonitoring,
  type BrowserIssueMonitor,
} from 'vouchington-tooling/playwright'
import { monitorUiErrors, type ExpectedServerError } from './ui-error-monitor.mts'
import { browserTestOptions } from './browser-test-options.mts'
import { guardPlaywrightTestTimeouts, playwrightTestTimeout } from '../config/test-timeout.mts'

interface BrowserErrorFixtures {
  browserErrors: BrowserIssueMonitor
}

interface BrowserErrorFixtureArgs {
  context: BrowserContext
  vouchaTestTimeout?: void
}

interface ClientIpFixtures {
  clientIp: string
}

interface UiErrorFixtures {
  allowErrorPage: string | undefined
  allowErrorToasts: string | undefined
  expectedServerErrors: ExpectedServerError[]
  uiErrors: void
}

const monitorBrowserErrors = createBrowserErrorsFixture({
  ...browserTestOptions,
  assertTimeout: playwrightTestTimeout,
})

export async function browserErrorsFixture(
  { context, vouchaTestTimeout: _timeoutGuard }: BrowserErrorFixtureArgs,
  run: (monitor: BrowserIssueMonitor) => Promise<void>,
  testInfo: TestInfo,
) {
  await monitorBrowserErrors({ context }, run, testInfo)
}

export async function uiErrorsFixture(
  {
    context,
    allowErrorPage,
    allowErrorToasts,
    expectedServerErrors,
  }: Pick<UiErrorFixtures, 'allowErrorPage' | 'allowErrorToasts' | 'expectedServerErrors'> & {
    context: BrowserContext
  },
  run: () => Promise<void>,
  testInfo: TestInfo,
) {
  const monitor = await monitorUiErrors(context, {
    allowErrorPage,
    allowErrorToasts,
    expectedServerErrors,
  })
  await run()
  const failures = monitor.failures()
  if (failures.length > 0 && testInfo.status === 'passed') {
    throw new Error(`Unexpected app errors during the test:\n${failures.join('\n')}`)
  }
}

let clientIpCounter = 0

/**
 * Gives each test its own client IP on the auth API. Every browser in a shard reaches the Worker
 * from 127.0.0.1, and wrangler dev keeps a client-sent `CF-Connecting-IP` (production Cloudflare
 * overwrites it), so without this every real login in the shard shares one IP-keyed limiter
 * (`assertEmailTokenVerificationAllowed` refuses the 10th verification per IP per minute).
 */
export async function clientIpFixture(
  { context, baseURL }: { context: BrowserContext; baseURL: string | undefined },
  run: (clientIp: string) => Promise<void>,
  testInfo: TestInfo,
) {
  clientIpCounter += 1
  const clientIp = `2001:db8:${testInfo.workerIndex.toString(16)}:${testInfo.retry.toString(16)}::${clientIpCounter.toString(16)}`
  const workerOrigin = new URL(baseURL ?? 'http://localhost').origin
  await context.route(
    url => url.origin === workerOrigin && url.pathname.startsWith('/api/v1/auth/'),
    async route => {
      const headers = await route.request().allHeaders()
      // fallback lets a spec's own handlers still run; an IP the test set itself wins.
      await route.fallback({ headers: { 'cf-connecting-ip': clientIp, ...headers } })
    },
  )
  await run(clientIp)
}

export const test = runnablePlaywrightTest(
  guardPlaywrightTestTimeouts(base).extend<
    BrowserErrorFixtures & ClientIpFixtures & UiErrorFixtures
  >({
    clientIp: [clientIpFixture, { auto: true }],
    browserErrors: [browserErrorsFixture, { auto: true }],
    // Set via test.use() with a reason; each opts a spec out of one failure class on purpose.
    allowErrorPage: [undefined, { option: true }],
    allowErrorToasts: [undefined, { option: true }],
    expectedServerErrors: [[], { option: true }],
    uiErrors: [uiErrorsFixture, { auto: true }],
  }),
)

export { protectPlaywrightHookTimeouts } from '../config/test-timeout.mts'

export { expect }
export type { RunnablePlaywrightTestInfo as TestInfo } from 'vouchington-tooling/playwright-config'
export type { Browser, BrowserContext, Locator, Page, Request } from '@playwright/test'

export function withMonitoredPage<T>(
  browserOrContext: Browser | BrowserContext,
  testInfo: TestInfo,
  callback: (page: Page) => Promise<T>,
) {
  return withBrowserIssueMonitoring(browserOrContext, testInfo, callback, browserTestOptions)
}
