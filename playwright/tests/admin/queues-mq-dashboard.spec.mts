import { navigateTo } from '@vouchington/playwright'
import { test, expect } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'

// The GlideMQ dashboard is a standalone page outside the Next.js app shell, so it never sets
// data-hydrated. It uses @vouchington/playwright's navigateTo directly (this file is exempt from that import ban in playwright/.oxlintrc.json).
test.describe('Queue Dashboard — GlideMQ', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('loads the GlideMQ dashboard with its fetch and SSE connections allowed by CSP', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const violations: string[] = []
      ;(window as unknown as { playwrightCspViolations: string[] }).playwrightCspViolations =
        violations
      window.addEventListener('securitypolicyviolation', event => {
        violations.push(`${event.effectiveDirective}:${event.blockedURI}`)
      })
    })
    await page.route('https://fonts.googleapis.com/**', route =>
      route.fulfill({ contentType: 'text/css', body: '' }),
    )
    const queuesResponse = page.waitForResponse(response =>
      response.url().endsWith('/admin/mq-dashboard/api/queues'),
    )
    const eventsResponse = page.waitForResponse(response =>
      response.url().endsWith('/admin/mq-dashboard/api/events'),
    )

    await navigateTo(page, '/admin/mq-dashboard', { waitUntil: 'load' })
    await expect(page).toHaveTitle(/glide-mq dashboard/i)

    const queues = await queuesResponse
    expect(queues.status()).toBe(200)
    expect(Array.isArray(await queues.json())).toBe(true)
    const events = await eventsResponse
    expect(events.status()).toBe(200)
    expect(events.headers()['content-type']).toContain('text/event-stream')
    expect(
      await page.evaluate(
        () => (window as unknown as { playwrightCspViolations: string[] }).playwrightCspViolations,
      ),
    ).toStrictEqual([])
  })
})
