import { navigateTo } from '../helpers/hydration.mts'
import { test, expect, type Page } from '../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../helpers/auth-state.mts'

const TARGET_QUEUE_NAME = 'background'
const TARGET_SCHEDULE_ID = 'dispatchGithubFriends'
const TARGET_JOB_NAME = `find-your-friends.${TARGET_SCHEDULE_ID}`

async function listTargetJobIds(page: Page): Promise<string[]> {
  return page.evaluate(
    async ({ queueName, jobName }) => {
      const params = new URLSearchParams({ name: jobName })
      const response = await fetch(
        `/admin/mq-dashboard/api/queues/${queueName}/search?${params.toString()}`,
        { credentials: 'include' },
      )
      if (!response.ok) {
        throw new Error(`Failed to list jobs: ${response.status}`)
      }
      const jobs = (await response.json()) as Array<{ id: string | number }>
      return jobs.map(job => String(job.id))
    },
    { queueName: TARGET_QUEUE_NAME, jobName: TARGET_JOB_NAME },
  )
}

async function deleteQueueJob(page: Page, jobId: string): Promise<void> {
  await page.evaluate(
    async ({ queueName, id }) => {
      const response = await fetch(
        `/admin/mq-dashboard/api/queues/${queueName}/jobs/${encodeURIComponent(id)}`,
        { method: 'DELETE', credentials: 'include' },
      )
      if (!response.ok && response.status !== 404) {
        throw new Error(`Failed to delete job ${id}: ${response.status}`)
      }
    },
    { queueName: TARGET_QUEUE_NAME, id: jobId },
  )
}

async function clearTargetJobs(page: Page): Promise<void> {
  const existingIds = await listTargetJobIds(page)
  await Promise.all(existingIds.map(id => deleteQueueJob(page, id)))
}

async function removeTargetJobsNotIn(page: Page, beforeIds: ReadonlySet<string>): Promise<void> {
  const remainingIds = await listTargetJobIds(page)
  const newIds = remainingIds.filter(id => !beforeIds.has(id))
  await Promise.all(newIds.map(id => deleteQueueJob(page, id)))
}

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

    await clearTargetJobs(page)
    const beforeIds = new Set(await listTargetJobIds(page))

    const table = page.getByTestId('scheduled-jobs-table')
    await expect(table).toBeVisible()
    const row = table.getByRole('row').filter({ hasText: TARGET_JOB_NAME })
    await expect(row).toBeVisible()
    await expect(row.getByRole('cell').first()).toHaveText(TARGET_QUEUE_NAME)

    await row.getByTestId('queue-catalog-table-activate').click()
    await expect(page.getByRole('alertdialog')).toBeVisible()

    try {
      const triggerResponse = page.waitForResponse(
        res =>
          res.url().endsWith(`/api/v1/mq/scheduled-jobs/${TARGET_SCHEDULE_ID}/runs`) &&
          res.request().method() === 'POST',
      )
      await page.getByTestId('scheduled-job-trigger-dialog-trigger').click()
      const triggered = await triggerResponse
      expect(triggered.ok()).toBe(true)
      await expect(page.getByRole('alertdialog')).toBeHidden()

      const afterIds = await listTargetJobIds(page)
      const jobId = afterIds.find(id => !beforeIds.has(id))
      expect(jobId).toBeDefined()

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
        .filter({ has: dashboardPage.getByRole('cell', { name: jobId!, exact: true }) })
        .filter({ hasText: TARGET_JOB_NAME })
      await expect(jobRow).toBeVisible()

      const jobDetailResponse = dashboardPage.waitForResponse(
        res =>
          res
            .url()
            .endsWith(
              `/admin/mq-dashboard/api/queues/${TARGET_QUEUE_NAME}/job/${encodeURIComponent(jobId!)}`,
            ) && res.request().method() === 'GET',
      )
      await jobRow.getByRole('cell').first().click()
      const jobDetail = await jobDetailResponse
      expect(jobDetail.ok()).toBe(true)
      expect(await jobDetail.json()).toMatchObject({ id: jobId, name: TARGET_JOB_NAME })

      const inspector = dashboardPage
        .getByRole('complementary')
        .filter({ hasText: `Job #${jobId}` })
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
              `/admin/mq-dashboard/api/queues/${TARGET_QUEUE_NAME}/jobs/${encodeURIComponent(jobId!)}`,
            ) && res.request().method() === 'DELETE',
      )
      await jobRow.getByRole('button', { name: 'Remove' }).click()
      expect((await removeResponse).ok()).toBe(true)
    } finally {
      await removeTargetJobsNotIn(page, beforeIds)
    }
  })
})
