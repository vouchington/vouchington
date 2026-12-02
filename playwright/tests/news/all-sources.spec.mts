import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { cleanupTestRssFeedFixture } from '../../helpers/rss-article-fixture.mts'
import { insertTestRssFeed } from '../../../backend/test-helpers/entities/rss-feeds.mts'

let channelSlug = ''
let channelTitle = ''
let channelTopicId = ''
let channelFeedId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  channelSlug = `pw-channel-${suffix}`
  const feedTitle = `PW Channel ${suffix}`
  channelTitle = `${feedTitle} (Video)`

  const topic = await insertTestTopic(feedTitle, channelSlug, 'rss_feed')
  channelTopicId = topic.id
  channelFeedId = await insertTestRssFeed({
    topicId: topic.id,
    title: feedTitle,
    feedType: 'video',
  })
})

test.afterAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  await cleanupTestRssFeedFixture({
    feedId: channelFeedId,
    topicId: channelTopicId,
    errorContext: 'all-sources video channel cleanup failed',
  })
})

test.describe('All News Sources page', () => {
  test('signed-in user can follow source and topic, verify on /my/news-sources, and unfollow', async ({
    page,
  }) => {
    await withCleanUser(page)
    await navigateTo(page, '/news-sources')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('News Sources')

    const list = page.getByTestId('news-sources-list')
    await expect(list).toBeVisible()
    await expect(page.getByTestId('source-subscribe-news')).toHaveCount(0)
    await expect(page.getByTestId('source-list-follow-source-button').first()).toBeVisible()
    await expect(page.getByTestId('source-list-follow-topic-button').first()).toBeVisible()

    const firstItem = list.getByTestId('source-list-item').first()
    await expect(firstItem).toBeVisible()

    const sourceTitle = requireTestValue(
      (await firstItem.getByRole('heading', { level: 2 }).getByRole('link').textContent())?.trim(),
      'Expected source title',
    )

    const followSourceButton = firstItem.getByTestId('source-list-follow-source-button')
    const followSourceResponse = page.waitForResponse(
      response =>
        response.request().method() === 'PUT' &&
        /\/api\/v1\/bookmarks\/rss_feed\/[^/]+\/follow/.test(response.url()) &&
        response.status() < 400,
    )
    await followSourceButton.click()
    await followSourceResponse
    await expect(followSourceButton).toHaveAttribute('aria-pressed', 'true')

    const followTopicButton = firstItem.getByTestId('source-list-follow-topic-button')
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

    await page.reload()
    await expect(channelCard.getByTestId('source-list-follow-source-button')).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await channelCard.getByRole('heading', { level: 2 }).getByRole('link').click()
    await expect(page).toHaveURL(`/source/${channelSlug}/latest`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
