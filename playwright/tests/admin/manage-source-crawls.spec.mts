import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestRssFeedCrawl } from '../../helpers/insert-test-rss-feed-crawl.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

async function seedSource() {
  const suffix = randomSuffix()
  const slug = `source-crawl-test-${suffix}`
  const topic = await insertTestTopic(`Source Crawl Test Topic ${suffix}`, slug, 'rss_feed')
  const feed = await insertTestRssFeed(topic.id, `source-crawl-${suffix}`)
  return { topicId: topic.id, slug, feedId: feed.id }
}

test.describe('Admin Source Crawl Pages', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('admin triggers a source crawl and sees it enqueued', async ({ page }) => {
    const { topicId: sourceTopicId, feedId: rssFeedId } = await seedSource()
    await navigateTo(page, `/source/${sourceTopicId}/settings/source`)
    await expect(page.getByTestId('crawl-history-section')).toBeVisible()
    await waitForBelowFoldHydration(page)

    const triggerButton = page.getByTestId('feed-actions-section-trigger-crawl')
    await triggerButton.scrollIntoViewIfNeeded()

    const refreshResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/rss-feeds/${rssFeedId}/refreshes`) &&
        response.request().method() === 'POST',
    )
    await triggerButton.click()
    expect((await refreshResponse).status()).toBe(200)

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'RSS refresh enqueued' }),
    ).toBeVisible()
    await expect(triggerButton).toBeEnabled()
  })

  test('admin navigates from source settings to crawl history, crawl detail, and ingested items', async ({
    page,
  }) => {
    const { topicId: sourceTopicId, slug: sourceTopicSlug, feedId } = await seedSource()
    const { id: crawlId } = await insertTestRssFeedCrawl(feedId, {
      responseCode: 200,
      feedData: {
        items: [{ id: 'item-1', title: 'Test Crawl Item', url: 'https://example.com/1' }],
      },
    })
    await navigateTo(page, `/source/${sourceTopicId}/settings/source`)
    await expect(page.getByTestId('crawl-history-section')).toBeVisible()
    await expect(page.getByTestId('crawl-history-view-ingested-items')).toBeVisible()

    await page.getByTestId('crawl-history-view-all-crawls').click()
    await expect(page).toHaveURL(`/source/${sourceTopicId}/crawls`)
    await expect(page.getByTestId('source-crawls-heading')).toBeVisible()
    await expect(page.getByTestId('source-crawls-view-items')).toBeVisible()
    await expect(page.getByTestId('source-crawls-table')).toBeVisible()
    const firstCrawlRow = page.getByTestId('source-crawl-row').first()
    await expect(firstCrawlRow).toBeVisible()

    await firstCrawlRow.click()
    await expect(page).toHaveURL(`/source/${sourceTopicSlug}/crawls/${crawlId}`)
    await expect(page.getByTestId('source-crawl-detail-heading')).toBeVisible()
    await expect(page.getByTestId('source-crawl-outcome-banner')).toBeVisible()
    await expect(page.getByTestId('source-crawl-feed-items')).toContainText('Test Crawl Item')

    await page.getByTestId('source-crawl-detail-view-items').click()
    await expect(page).toHaveURL(`/source/${sourceTopicSlug}/latest`)
    await expect(page.getByTestId('topic-detail-header')).toBeVisible()
  })
})
