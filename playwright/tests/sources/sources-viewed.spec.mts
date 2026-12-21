import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'

test.describe('Recently Viewed Sources', () => {
  test('visiting a source detail page records the view and it appears on /my/news-sources/viewed', async ({
    page,
  }) => {
    await withCleanUser(page)
    const suffix = randomSuffix()
    const slug = `viewed-source-${suffix}`
    const { id: topicId } = await insertTestTopic(`Viewed Test Feed ${suffix}`, slug, 'rss_feed')
    const feed = await insertTestRssFeed(topicId, suffix)

    await navigateTo(page, `/source/${slug}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      `Viewed Test Feed ${suffix}`,
    )
    const viewsResponse = page.waitForResponse(
      r => r.url().endsWith('/api/v1/events') && r.request().method() === 'POST',
    )
    await page.keyboard.press('Tab')
    const response = await viewsResponse
    expect(response.request().postDataJSON()).toMatchObject({
      events: expect.arrayContaining([
        { type: 'page_view', page_kind: 'topic', page_id: topicId },
        { type: 'page_view', page_kind: 'rss_feed', page_id: feed.id },
      ]),
    })
    expect(await response.json()).toStrictEqual({ accepted: 2, rejected: 0 })

    await page.getByRole('link', { name: 'Recently Viewed News Sources', exact: true }).click()
    await expect(page).toHaveURL('/my/news-sources/viewed')
    await expect(page.getByTestId('my-news-sources-viewed-page')).toBeVisible()
    const viewedCard = page
      .getByTestId('source-list-item')
      .filter({ hasText: `Test Feed ${suffix}` })
    await expect(viewedCard).toBeVisible()

    await reloadPage(page)
    await expect(viewedCard).toBeVisible()

    await viewedCard.getByRole('heading', { level: 2 }).getByRole('link').click()
    await expect(page).toHaveURL(`/source/${slug}/latest`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      `Viewed Test Feed ${suffix}`,
    )
  })
})
