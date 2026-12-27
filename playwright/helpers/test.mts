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
} from '@vouchington/playwright/config'
import {
  createBrowserErrorsFixture,
  monitorUiErrors,
  withMonitoredPage as withBrowserIssueMonitoring,
  type BrowserIssueMonitor,
  type ExpectedServerError,
} from '@vouchington/playwright'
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

interface UiErrorOptions {
  allowErrorPage: string | undefined
  allowErrorToasts: string | undefined
  expectedServerErrors: ExpectedServerError[]
}

// The route and global error boundaries render AppErrorPanel with these roots. Inline form validation
// has other markers, so a test that triggers it on purpose is not flagged.
const ERROR_PAGE_SELECTOR = '[data-pw="error-page"],[data-pw="global-error-page"]'

export type WithMonitoredPage = <T>(callback: (page: Page) => Promise<T>) => Promise<T>

interface UiErrorFixtures extends UiErrorOptions {
  uiErrors: void
  withMonitoredPage: WithMonitoredPage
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

function assertNoUiErrors(failures: string[]) {
  if (failures.length > 0) {
    throw new Error(`Unexpected app errors during the test:\n${failures.join('\n')}`)
  }
}

async function uiErrorsFixture(
  {
    context,
    allowErrorPage,
    allowErrorToasts,
    expectedServerErrors,
  }: UiErrorOptions & {
    context: BrowserContext
  },
  run: () => Promise<void>,
  testInfo: TestInfo,
) {
  const monitor = await monitorUiErrors(context, {
    errorPageSelector: ERROR_PAGE_SELECTOR,
    allowErrorPage,
    allowErrorToasts,
    expectedServerErrors,
  })
  await run()
  const failures = monitor.failures()
  if (testInfo.status === 'passed') assertNoUiErrors(failures)
}

async function attachSecondaryPageErrors(testInfo: TestInfo, failures: string[]) {
  if (failures.length === 0) return
  try {
    await testInfo.attach('Secondary page app errors', {
      body: failures.join('\n'),
      contentType: 'text/plain',
    })
  } catch (err) {
    console.warn('Could not attach secondary page app errors', err)
  }
}

export async function withMonitoredPageFixture(
  {
    browser,
    allowErrorPage,
    allowErrorToasts,
    expectedServerErrors,
  }: UiErrorOptions & {
    browser: Browser
  },
  run: (withMonitoredPage: WithMonitoredPage) => Promise<void>,
  testInfo: TestInfo,
) {
  await run(<T,>(callback: (page: Page) => Promise<T>) =>
    withBrowserIssueMonitoring(
      browser,
      testInfo,
      async page => {
        const monitor = await monitorUiErrors(page.context(), {
          errorPageSelector: ERROR_PAGE_SELECTOR,
          allowErrorPage,
          allowErrorToasts,
          expectedServerErrors,
        })
        let result: T
        try {
          result = await callback(page)
        } catch (err) {
          await attachSecondaryPageErrors(testInfo, monitor.failures())
          throw err
        }
        assertNoUiErrors(monitor.failures())
        return result
      },
      browserTestOptions,
    ),
  )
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
  // The limiter counts an IPv6 /64 as one address, so the unique part is in the first 64 bits.
  // A retry runs in a new worker, which has its own index.
  const clientIp = `2001:db8:${testInfo.workerIndex.toString(16)}:${clientIpCounter.toString(16)}::1`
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
    withMonitoredPage: withMonitoredPageFixture,
  }),
)

export { protectPlaywrightHookTimeouts } from '../config/test-timeout.mts'

export { expect }
export type { RunnablePlaywrightTestInfo as TestInfo } from '@vouchington/playwright/config'
export type { Browser, BrowserContext, Locator, Page, Request } from '@playwright/test'
