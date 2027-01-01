import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { searchNews } from '../../helpers/search-news.mts'
import {
  insertTestStory,
  setTestItemStoryId,
} from '../../../backend/test-helpers/entities/stories.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { upsertTestArticleUrl } from '../../helpers/rss-article-fixture.mts'
import { insertTestRssFeedItem } from '../../../backend/test-helpers/entities/rss-feed-items.mts'

function waitForPostCreate(page: Page) {
  return page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/posts' &&
      response.status() === 201,
  )
}

test.describe('News full-story discussion CTA', () => {
  test.use({ storageState: AUTH_STATE })

  test('clicking discuss the full story creates a story post and persists a comment', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const topic = await insertTestTopic(
      `Full Story Discussion ${suffix}`,
      `full-story-discussion-${suffix}`,
    )
    const feed = await insertTestRssFeed(topic.id, suffix)
    const story = await insertTestStory({ title: `Playwright Full Story ${suffix}` })

    for (const index of [1, 2]) {
      const articleUrl = `https://${feed.hostname}/full-story-discussion-${suffix}-${index}`
      const urlId = await upsertTestArticleUrl({
        url: articleUrl,
        hostnameId: feed.hostnameId,
        pathname: `/full-story-discussion-${suffix}-${index}`,
      })
      const itemId = await insertTestRssFeedItem({
        rssFeedId: feed.id,
        urlId,
        guid: `full-story-discussion-${suffix}-${index}`,
        itemData: {
          title: `Playwright Full Story Article ${suffix} ${index}`,
          link: articleUrl,
          guid: `full-story-discussion-${suffix}-${index}`,
          isoDate: new Date().toISOString(),
        },
        contentSha256: Buffer.from('03'.padStart(64, '0'), 'hex'),
      })
      await setTestItemStoryId(itemId, story.id)
    }

    const query = `Playwright Full Story Article ${suffix}`
    await navigateTo(page, '/news')
    await searchNews(page, query)

    const cluster = page
      .getByTestId('news-item-cluster')
      .filter({ hasText: `Playwright Full Story ${suffix}` })
      .first()
    const discussStoryBtn = cluster.getByTestId('news-item-cluster-discuss-story')
    await expect(discussStoryBtn).toBeVisible()
    // The button has no border, so its icon starts where text does: 16px inside the card's 1px border.
    const card = requireTestValue(await cluster.boundingBox(), 'Expected the story card')
    for (const button of [
      discussStoryBtn,
      cluster.getByTestId('news-item-cluster-related-toggle'),
    ]) {
      const icon = requireTestValue(await button.locator('svg').boundingBox(), 'Expected an icon')
      expect(icon.x - card.x).toBeCloseTo(17, 0)
    }

    // @story-teller system user is seeded by 0010-00-01-seed-agents.mts;
    // POST /api/v1/posts returns 201 and navigates to /story/<slug>.
    const createStoryResponse = waitForPostCreate(page)
    await discussStoryBtn.click()
    await createStoryResponse

    await expect(page).toHaveURL(/\/story\//)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      `Playwright Full Story ${suffix}`,
    )

    const commentTextarea = page.getByTestId('root-comment-textarea')
    await expect(commentTextarea).toBeVisible()
    const commentText = `Story discussion comment ${suffix}`
    await commentTextarea.pressSequentially(commentText)

    const commentResponse = waitForPostCreate(page)
    await page.getByTestId('comment-reply-submit').first().click()
    await commentResponse

    await expect(
      page.getByTestId('comment-node-content').filter({ hasText: commentText }),
    ).toBeVisible()

    await reloadPage(page)
    await expect(
      page.getByTestId('comment-node-content').filter({ hasText: commentText }),
    ).toBeVisible()
  })
})
