import { navigateTo } from '../helpers/hydration.mts'
import { expect, test, type Page } from '../helpers/test.mts'

const errorPageUrl = 'http://localhost/monitored-page-fixture-test'

async function showAppErrors(page: Page) {
  await page.route(errorPageUrl, route =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html data-hydrated="true"><main data-pw="error-page">Fixture error page</main><div data-sonner-toast data-type="error">Fixture error toast</div></html>',
    }),
  )
  await navigateTo(page, errorPageUrl)
}

test('rejects unexpected app errors on the monitored page', async ({ withMonitoredPage }) => {
  const result = withMonitoredPage(showAppErrors)
  await expect(result).rejects.toThrow(/Error boundary page rendered.*Fixture error page/)
  await expect(result).rejects.toThrow(/Error toast shown.*Fixture error toast/)
})

test.describe('with app error allowances', () => {
  test.use({
    allowErrorPage: 'Deliberately renders an app error page',
    allowErrorToasts: 'Deliberately renders an app error toast',
  })

  test('accepts app errors allowed by the spec on the monitored page', async ({
    withMonitoredPage,
  }) => {
    const result = withMonitoredPage(async page => {
      await showAppErrors(page)
      return page.getByText('Fixture error toast', { exact: true }).textContent()
    })
    await expect(result).resolves.toBe('Fixture error toast')
  })
})
