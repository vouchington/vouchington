import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import {
  cleanupTestRssFeedFixture,
  insertListedTestRssFeed,
} from '../../helpers/rss-article-fixture.mts'

test.describe('All News Sources page', () => {
  test('wraps a long source name on a 320px screen', async ({ page }) => {
    const suffix = randomSuffix()
    const sourceTitle = `LongSourceName${'WithoutAnySpaces'.repeat(4)}${suffix}`
    const topic = await insertTestTopic(sourceTitle, `pw-long-source-${suffix}`, 'rss_feed')
    const feedId = await insertListedTestRssFeed({
      topicId: topic.id,
      title: sourceTitle,
      feedType: 'article',
    })

    try {
      // Signed-out visitors can get a cached page from before this source existed.
      await withCleanUser(page)
      await page.setViewportSize({ width: 320, height: 800 })
      await navigateTo(page, '/news-sources')
      const name = page.getByRole('link', { name: sourceTitle, exact: true })
      await expect(name).toBeVisible()
      const right = await name.evaluate(link => link.getBoundingClientRect().right)
      expect(right).toBeLessThanOrEqual(320)
    } finally {
      await cleanupTestRssFeedFixture({
        feedId,
        errorContext: 'long source name cleanup failed',
      })
    }
  })

  test('signed-in user can follow source and topic, verify on /my/news-sources, and unfollow', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const sourceTitle = `PW News Source ${suffix}`
    // Follow a source this test owns: other specs add and delete the sources around it.
    const topic = await insertTestTopic(sourceTitle, `pw-news-source-${suffix}`, 'rss_feed')
    const feedId = await insertListedTestRssFeed({
      topicId: topic.id,
      title: sourceTitle,
      feedType: 'article',
    })

    try {
      await withCleanUser(page)
      await navigateTo(page, '/news-sources')

      await expect(page.getByRole('heading', { level: 1 })).toContainText('News Sources')

      const list = page.getByTestId('news-sources-list')
      await expect(list).toBeVisible()
      await expect(page.getByTestId('source-subscribe-news')).toHaveCount(0)

      const sourceCard = list.getByTestId('source-list-item').filter({ hasText: sourceTitle })
      await expect(sourceCard).toBeVisible()

      const followSourceButton = sourceCard.getByTestId('source-list-follow-source-button')
      const followSourceResponse = page.waitForResponse(
        response =>
          response.request().method() === 'PUT' &&
          /\/api\/v1\/bookmarks\/rss_feed\/[^/]+\/follow/.test(response.url()) &&
          response.status() < 400,
      )
      await followSourceButton.click()
      await followSourceResponse
      await expect(followSourceButton).toHaveAttribute('aria-pressed', 'true')

      const followTopicButton = sourceCard.getByTestId('source-list-follow-topic-button')
      const followTopicResponse = page.waitForResponse(
        response =>
          response.request().method() === 'PUT' &&
          /\/api\/v1\/bookmarks\/topic\/[^/]+\/follow/.test(response.url()) &&
          response.status() < 400,
      )
      await followTopicButton.click()
      await followTopicResponse
      await expect(followTopicButton).toHaveAttribute('aria-pressed', 'true')

      await page.getByTestId('sidebar-nav-my-news-sources').click()
      await expect(page).toHaveURL('/my/news-sources')

      const followedCard = page.getByTestId('source-list-item').filter({ hasText: sourceTitle })
      await expect(followedCard).toBeVisible()

      const unfollowSourceResponse = page.waitForResponse(
        response =>
          response.request().method() === 'DELETE' &&
          /\/api\/v1\/bookmarks\/rss_feed\/[^/]+\/follow/.test(response.url()) &&
          response.status() < 400,
      )
      await followedCard.getByTestId('source-list-follow-source-button').click()
      await unfollowSourceResponse
      await expect(followedCard).toHaveCount(0)
    } finally {
      // Omit topicId: the feed insert links url_hostnames.topic_id (ON DELETE RESTRICT).
      await cleanupTestRssFeedFixture({ feedId, errorContext: 'all sources news feed cleanup' })
    }
  })

  test('signed-out user clicking follow redirects to login', async ({ page }) => {
    await navigateTo(page, '/news-sources')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('News Sources')

    const list = page.getByTestId('news-sources-list')
    await expect(list).toBeVisible()

    await list
      .getByTestId('source-list-item')
      .first()
      .getByTestId('signed-out-follow-link')
      .first()
      .click()

    await expect(page).toHaveURL(/\/login\?.*next=%2Fnews-sources.*intent=follow/)
  })
})

test.describe('All Channels page', () => {
  test('signed-in user can follow video channel, persist across reload, and open source detail', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const channelSlug = `pw-channel-${suffix}`
    const feedTitle = `PW Channel ${suffix}`
    const channelTitle = `${feedTitle} (Video)`

    const topic = await insertTestTopic(feedTitle, channelSlug, 'rss_feed')
    const channelFeedId = await insertListedTestRssFeed({
      topicId: topic.id,
      title: feedTitle,
      feedType: 'video',
    })

    try {
      await withCleanUser(page)
      await navigateTo(page, '/channels')

      await expect(page.getByRole('heading', { level: 1 })).toContainText('Channels')

      const channelsList = page.getByTestId('channels-list')
      await expect(channelsList).toBeVisible()

      const channelCard = channelsList
        .getByTestId('source-list-item')
        .filter({ hasText: channelTitle })
      await expect(channelCard).toBeVisible()

      const followButton = channelCard.getByTestId('source-list-follow-source-button')
      const followResponse = page.waitForResponse(
        response =>
          response.request().method() === 'PUT' &&
          /\/api\/v1\/bookmarks\/rss_feed\/[^/]+\/follow/.test(response.url()) &&
          response.status() < 400,
      )
      await followButton.click()
      await followResponse
      await expect(followButton).toHaveAttribute('aria-pressed', 'true')

      await reloadPage(page)
      await expect(channelCard.getByTestId('source-list-follow-source-button')).toHaveAttribute(
        'aria-pressed',
        'true',
      )

      await channelCard.getByRole('heading', { level: 2 }).getByRole('link').click()
      await expect(page).toHaveURL(`/source/${channelSlug}/latest`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    } finally {
      // Omit topicId: insertTestRssFeed links url_hostnames.topic_id (ON DELETE RESTRICT).
      await cleanupTestRssFeedFixture({
        feedId: channelFeedId,
        errorContext: 'all-sources video channel cleanup failed',
      })
    }
  })
})
