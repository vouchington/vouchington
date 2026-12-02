import { test, expect } from '../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../helpers/auth-state.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

const TARGET_QUEUE_NAME = 'find-your-friends'
const TARGET_JOB_NAME = 'dispatchGithubFriends'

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
    const row = table.getByRole('row').filter({ hasText: TARGET_JOB_NAME })
    await expect(row).toBeVisible()
    await expect(row.getByRole('cell').first()).toHaveText(TARGET_QUEUE_NAME)

    await row.getByTestId('queue-catalog-table-activate').click()
    await expect(page.getByRole('alertdialog')).toBeVisible()

    const triggerResponse = page.waitForResponse(
      res =>
        res.url().endsWith(`/api/v1/mq/scheduled-jobs/${TARGET_JOB_NAME}/runs`) &&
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

    const queueCell = dashboardPage.getByRole('cell', { name: TARGET_QUEUE_NAME, exact: true })
    await expect(queueCell).toBeVisible()
    await queueCell.click()

    await expect(
      dashboardPage
        .getByRole('heading', { name: TARGET_QUEUE_NAME })
        .or(dashboardPage.getByText(TARGET_QUEUE_NAME).first()),
    ).toBeVisible()
    await expect(dashboardPage.getByRole('columnheader', { name: 'State' })).toBeVisible()

    const searchInput = dashboardPage.getByPlaceholder('Search by job name...')
    await searchInput.fill(TARGET_JOB_NAME)
    const searchResponse = dashboardPage.waitForResponse(
      res =>
        res.url().includes(`/admin/mq-dashboard/api/queues/${TARGET_QUEUE_NAME}/search`) &&
        res.request().method() === 'GET',
    )
    await dashboardPage.getByRole('button', { name: 'Search', exact: true }).click()
    expect((await searchResponse).ok()).toBe(true)

    const jobRow = dashboardPage
      .getByRole('table')
      .getByRole('row')
      .filter({ hasText: TARGET_JOB_NAME })
      .first()
    await expect(jobRow).toBeVisible()
    const jobId = (await jobRow.getByRole('cell').first().innerText()).trim()
    expect(jobId).not.toBe('')

    const jobDetailResponse = dashboardPage.waitForResponse(
      res =>
        res
          .url()
          .endsWith(
            `/admin/mq-dashboard/api/queues/${TARGET_QUEUE_NAME}/job/${encodeURIComponent(jobId)}`,
          ) && res.request().method() === 'GET',
    )
    await jobRow.getByRole('cell').first().click()
    const jobDetail = await jobDetailResponse
    expect(jobDetail.ok()).toBe(true)
    expect(await jobDetail.json()).toMatchObject({ id: jobId, name: TARGET_JOB_NAME })

    const inspector = dashboardPage.getByRole('complementary').filter({ hasText: `Job #${jobId}` })
    await expect(inspector).toBeVisible()
    await expect(inspector.getByText('Job Data')).toBeVisible()

    await inspector.getByText('Details', { exact: true }).click()
    await expect(inspector.getByText('State', { exact: true })).toBeVisible()
    await expect(inspector.getByText('Attempts', { exact: true })).toBeVisible()

    await inspector.getByRole('button', { name: '×' }).click()
    await expect(inspector).not.toBeInViewport()

    const removeResponse = dashboardPage.waitForResponse(
      res =>
        res
          .url()
          .endsWith(
            `/admin/mq-dashboard/api/queues/${TARGET_QUEUE_NAME}/jobs/${encodeURIComponent(jobId)}`,
          ) && res.request().method() === 'DELETE',
    )
    await jobRow.getByRole('button', { name: 'Remove' }).click()
    expect((await removeResponse).ok()).toBe(true)
  })
})
