import { test, expect, type Locator, type Page } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { mockCompletedRssFeedImport } from '../../helpers/rss-feed-import-route-mocks.mts'

async function submitFeedUrls(
  page: Page,
  path: '/my/podcasts/import-export' | '/my/channels/import-export',
  feedUrl: string,
): Promise<Locator> {
  await mockCompletedRssFeedImport(page)
  await navigateTo(page, path)

  await expect(page.getByTestId('settings-page-header')).toBeVisible()
  await page.getByLabel('Source URLs to import').pressSequentially(feedUrl)
  await page.getByTestId('import-urls-button').click()

  return page.getByTestId('import-progress')
}

test.describe('RSS feed import flows', () => {
  test.use({ storageState: AUTH_STATE })

  test('submits podcast URLs on /my/podcasts/import-export', async ({ page }) => {
    const progress = await submitFeedUrls(
      page,
      '/my/podcasts/import-export',
      'https://podcast.example.com/feed.xml',
    )

    await expect(progress).toBeVisible()
    await expect(progress).toContainText('Done')
    await expect(progress.getByTestId('progress')).toHaveAttribute('aria-valuenow', '100')
  })

  test('submits channel URLs on /my/channels/import-export', async ({ page }) => {
    const progress = await submitFeedUrls(
      page,
      '/my/channels/import-export',
      'https://channel.example.com/videos.xml',
    )

    await expect(progress).toBeVisible()
    await expect(progress).toContainText('Done')
    await expect(progress.getByTestId('progress')).toHaveAttribute('aria-valuenow', '100')
  })
})

test('submits topic names on /my/topics/import-export', async ({ page }) => {
  await withCleanUser(page)
  await navigateTo(page, '/my/topics/import-export')

  await expect(page.getByTestId('settings-page-header')).toBeVisible()
  await expect(page.getByTestId('import-export-manager-export-topics-json')).toBeVisible()

  const textarea = page.getByLabel('Topic names to import')
  await textarea.pressSequentially('Chase Sapphire Preferred')

  const responsePromise = page.waitForResponse(
    response =>
      response.url().endsWith('/api/v1/my/import/topics') && response.request().method() === 'POST',
  )
  await page.getByTestId('import-urls-button').click()
  const response = await responsePromise
  expect(response.ok()).toBe(true)

  await expect(textarea).toHaveValue('')
})
