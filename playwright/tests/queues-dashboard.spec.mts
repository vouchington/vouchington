import { test, expect } from '../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../helpers/auth-state.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('Queue Dashboard', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('admin triggers a scheduled job, opens the GlideMQ dashboard, opens the queue, and inspects the job', async ({
    context,
    page,
  }) => {
    await context.route('https://fonts.googleapis.com/**', route =>
      route.fulfill({ contentType: 'text/css', body: '' }),
    )

    await navigateTo(page, '/admin/queues')
    await expect(page.getByTestId('queues-heading')).toBeVisible()

    const table = page.getByTestId('scheduled-jobs-table')
    await expect(table).toBeVisible()
    const row = table.getByRole('row').nth(1)
    await expect(row).toBeVisible()
    const queueName = (await row.getByRole('cell').first().innerText()).trim()
    expect(queueName).not.toBe('')

    await row.getByTestId('queue-catalog-table-activate').click()
    await expect(page.getByRole('alertdialog')).toBeVisible()

    const triggerResponse = page.waitForResponse(
      res =>
        res.url().includes('/api/v1/mq/scheduled-jobs/') &&
        res.url().endsWith('/runs') &&
        res.request().method() === 'POST',
    )
    await page.getByTestId('scheduled-job-trigger-dialog-trigger').click()
    const triggered = await triggerResponse
    expect(triggered.ok()).toBe(true)
    await expect(page.getByRole('alertdialog')).toBeHidden()

    const dashboardPagePromise = context.waitForEvent('page')
    await page.getByTestId('glidemq-dashboard-link').click()
    const dashboardPage = await dashboardPagePromise
    await dashboardPage.waitForLoadState('load')
    await expect(dashboardPage).toHaveURL(/\/admin\/mq-dashboard/)
    await expect(dashboardPage).toHaveTitle(/glide-mq dashboard/i)

    const queueCell = dashboardPage.getByRole('cell', { name: queueName, exact: true })
    await expect(queueCell).toBeVisible()
    await queueCell.click()

    await expect(
      dashboardPage
        .getByRole('heading', { name: queueName })
        .or(dashboardPage.getByText(queueName).first()),
    ).toBeVisible()
    await expect(dashboardPage.getByRole('columnheader', { name: 'State' })).toBeVisible()

    const jobRow = dashboardPage
      .getByRole('table')
      .getByRole('row')
      .filter({ has: dashboardPage.getByRole('button', { name: 'Remove' }) })
      .first()
    await expect(jobRow).toBeVisible()
    await jobRow.getByRole('cell').first().click()

    const inspector = dashboardPage.getByRole('complementary').filter({ hasText: 'Job #' })
    await expect(inspector).toBeVisible()
    await expect(inspector).toContainText(/Job #(?!-)/)
    await expect(inspector.getByText('Job Data')).toBeVisible()

    await inspector.getByText('Details', { exact: true }).click()
    await expect(inspector.getByText('State', { exact: true })).toBeVisible()
    await expect(inspector.getByText('Attempts', { exact: true })).toBeVisible()

    await inspector.getByRole('button', { name: '×' }).click()
    await expect(inspector).not.toBeInViewport()
  })
})
