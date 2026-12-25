import { randomSuffix } from '@vouchington/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { expect, test } from '../../helpers/test.mts'

test('opens a source found in the top bar without signing in', async ({ page }) => {
  const suffix = randomSuffix()
  const slug = `searched-source-${suffix}`
  const { id: topicId } = await insertTestTopic(`Searched Feed ${suffix}`, slug, 'rss_feed')
  await insertTestRssFeed(topicId, suffix)

  await navigateTo(page, '/')
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByTestId('search-input').fill(suffix)
  await page.getByTestId('search-tab-sources').click()

  await page
    .getByTestId('search-group-sources')
    .getByText(`Test Feed ${suffix} (News Source)`)
    .click()

  await expect(page).toHaveURL(`/source/${slug}/latest`)
})
