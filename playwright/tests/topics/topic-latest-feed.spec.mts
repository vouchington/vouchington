import { expect, test } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { createTestRssFeedItemWithUrl } from '../../../backend/test-helpers/index.mts'

test.describe('Topic latest feed', () => {
  test('renders seeded RSS items on /card/[id]/latest and opens item modal', async ({ page }) => {
    const suffix = randomSuffix()
    const topicSlug = `card-latest-${suffix}`
    const topic = await insertTestTopic(`Card Latest ${suffix}`, topicSlug, 'card')
    const feed = await insertTestRssFeed(topic.id, suffix)
    const item = await createTestRssFeedItemWithUrl(feed.id)

    await navigateTo(page, `/card/${topicSlug}/latest`)

    await expect(page.getByTestId('topic-detail-tab-latest')).toHaveAttribute(
      'aria-current',
      'page',
    )

    const card = page.getByTestId('news-item-card').filter({ hasText: item.title })
    await expect(card).toBeVisible()

    await card.getByTestId('news-item-show-more-link').click()

    await expect(page).toHaveURL(new RegExp(`rss_item=${item.id}`))
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(item.title)
  })
})
