import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'

import { mockCompletedRssFeedImport } from '../../helpers/rss-feed-import-route-mocks.mts'

test.describe('News Sources Import / Export — /my/news-sources/import-export', () => {
  test.use({ storageState: AUTH_STATE })

  test('renders import and export cards', async ({ page }) => {
    await navigateTo(page, '/my/news-sources/import-export')
    await expect(page.getByTestId('settings-page-header')).toBeVisible()
    await expect(page.getByTestId('import-urls-button')).toBeVisible()
    await expect(page.getByTestId('upload-sources-file-button')).toBeVisible()
  })

  test('shows import progress bar after submitting URLs', async ({ page }) => {
    await mockCompletedRssFeedImport(page)

    await navigateTo(page, '/my/news-sources/import-export')

    const textarea = page.getByLabel('Source URLs to import')
    await textarea.pressSequentially('https://example.com/feed.xml')
    await page.getByTestId('import-urls-button').click()

    await expect(page.getByTestId('import-progress')).toBeVisible()
    await expect(page.getByTestId('import-progress')).toContainText('Done')
    await expect(page.getByTestId('import-progress').getByTestId('progress')).toHaveAttribute(
      'aria-valuenow',
      '100',
    )
  })

  test('lists the addresses that failed and puts them back in the box', async ({ page }) => {
    await mockCompletedRssFeedImport(page, {
      completedRows: 1,
      failedRows: 1,
      rows: [
        { id: 'row-1', input: 'https://example.com/feed.xml', status: 'followed' },
        { id: 'row-2', input: 'not a url', status: 'error', error_code: 'INVALID_URL' },
      ],
    })
    await navigateTo(page, '/my/news-sources/import-export')

    const textarea = page.getByLabel('Source URLs to import')
    await expect(textarea).toBeEnabled()
    await textarea.pressSequentially('https://example.com/feed.xml\nnot a url')
    await page.getByTestId('import-urls-button').click()

    await expect(page.getByTestId('import-failures')).toContainText('not a url')
    await expect(page.getByTestId('import-failures')).toContainText('not a valid web address')
    await page.getByTestId('import-failures-put-back').click()
    await expect(textarea).toHaveValue('not a url')
  })

  test('shows progress bar when uploading OPML file', async ({ page }) => {
    await mockCompletedRssFeedImport(page, { totalRows: 1 })

    await navigateTo(page, '/my/news-sources/import-export')

    const opmlContent = `<?xml version="1.0"?>
<opml version="2.0">
  <body>
    <outline text="Test" xmlUrl="https://opml-test.example.com/rss" type="rss" />
  </body>
</opml>`

    await page.getByTestId('upload-sources-file-button').click()
    const fileInput = page.locator('input[type="file"]')
    await fileInput.setInputFiles({
      name: 'feeds.opml',
      mimeType: 'application/xml',
      buffer: Buffer.from(opmlContent),
    })

    await expect(page.getByTestId('import-progress')).toBeVisible()
    await expect(page.getByTestId('import-progress')).toContainText('Done')
    await expect(page.getByTestId('import-progress').getByTestId('progress')).toHaveAttribute(
      'aria-valuenow',
      '100',
    )
  })

  test('export OPML and CSV buttons are visible', async ({ page }) => {
    await navigateTo(page, '/my/news-sources/import-export')
    await expect(page.getByTestId('export-opml-button')).toBeVisible()
    await expect(page.getByTestId('export-csv-button')).toBeVisible()
  })
})

async function exportCsvParams(page: Page): Promise<URLSearchParams> {
  const preflight = page.waitForRequest(request =>
    request.url().includes('/api/v1/my/export/rss-feeds?'),
  )
  await page.getByTestId('export-csv-button').click()
  return new URL((await preflight).url()).searchParams
}

test.describe('Podcasts Import / Export — /my/podcasts/import-export', () => {
  test.use({ storageState: AUTH_STATE })

  test('exports only podcast sources by default', async ({ page }) => {
    await navigateTo(page, '/my/podcasts/import-export')
    const params = await exportCsvParams(page)
    expect(params.get('feed_type')).toBe('podcast')
    expect(params.get('format')).toBe('csv')
  })
})

test.describe('Channels Import / Export — /my/channels/import-export', () => {
  test.use({ storageState: AUTH_STATE })

  test('exports only video sources by default', async ({ page }) => {
    await navigateTo(page, '/my/channels/import-export')
    const params = await exportCsvParams(page)
    expect(params.get('feed_type')).toBe('video')
    expect(params.get('format')).toBe('csv')
  })
})

test.describe('Topics Import / Export — /my/topics/import-export', () => {
  test.use({ storageState: AUTH_STATE })

  test('does not show source-type dropdown', async ({ page }) => {
    await navigateTo(page, '/my/topics/import-export')
    await expect(page.getByTestId('settings-page-header')).toBeVisible()
    await expect(page.getByTestId('import-export-type-select')).toBeHidden()
  })
})
