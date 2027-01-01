import { randomInt } from 'node:crypto'
import { navigateTo } from '../../helpers/hydration.mts'
import {
  createTestPost,
  createTestUrlWithHostname,
  createTestUser,
} from '../../../backend/test-helpers/index.mts'
import { insertHackerNewsRelatedUrlsForTest } from '../../../backend/test-helpers/hacker-news-related-urls.mts'
import {
  insertHackerNewsReferencesForTest,
  setHackerNewsReferenceFlagsForTest,
} from '../../../backend/test-helpers/hacker-news-references.mts'
import { insertTestRssFeedItem } from '../../../backend/test-helpers/entities/rss-feed-items.mts'
import { randomSuffix } from '@vouchington/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import {
  cleanupTestRssFeedFixture,
  upsertTestArticleUrl,
} from '../../helpers/rss-article-fixture.mts'
import { expect, test } from '../../helpers/test.mts'
import { applyFilterMenu, openFilterMenu } from '../../helpers/list-filters.mts'

test.describe('Hacker News references', () => {
  test.use({ storageState: AUTH_STATE })
  let rssItemId = ''
  let feedId = ''
  let topicId = ''
  let feedTitle = ''

  test.beforeEach(async () => {
    rssItemId = ''
    feedId = ''
    topicId = ''
    feedTitle = ''
    const suffix = `hn-refs-${randomSuffix()}`
    feedTitle = `Test Feed ${suffix}`
    const topic = await insertTestTopic(`HN Refs Topic ${suffix}`, `hn-refs-${suffix}`)
    topicId = topic.id
    const feed = await insertTestRssFeed(topicId, suffix)
    feedId = feed.id
    const articleUrl = `https://${feed.hostname}/hn-refs-${suffix}`
    const urlId = await upsertTestArticleUrl({
      url: articleUrl,
      hostnameId: feed.hostnameId,
      pathname: `/hn-refs-${suffix}`,
    })
    rssItemId = await insertTestRssFeedItem({
      rssFeedId: feedId,
      urlId,
      guid: `hn-refs-${suffix}`,
      itemData: {
        title: 'HN references article',
        link: articleUrl,
        guid: `hn-refs-${suffix}`,
        isoDate: '2026-01-15T00:00:00.000Z',
        description: 'Article used to cover Hacker News reference Playwright selectors.',
      },
      contentSha256: Buffer.from('03'.padStart(64, '0'), 'hex'),
    })
    await insertHackerNewsReferencesForTest({
      url_id: urlId,
      story_count: 1,
      comment_count: 2,
      stories: [
        {
          hacker_news_item_id: 4242,
          points: 17,
          reply_count: 5,
          posted_at: '2026-01-16T00:00:00.000Z',
        },
      ],
      comments: [
        {
          hacker_news_item_id: 4343,
          parent_story_item_id: 4242,
          posted_at: '2026-01-17T00:00:00.000Z',
        },
      ],
    })
    await setHackerNewsReferenceFlagsForTest([], [rssItemId])
  })

  test.afterEach(async () => {
    await cleanupTestRssFeedFixture({
      feedId,
      rssItemId,
      topicId,
      errorContext: 'hacker-news-references cleanup failed',
    })
  })

  test('links the stored threads in the RSS item modal', async ({ page }) => {
    await navigateTo(page, '/news')
    await openFilterMenu(page)
    await page.getByTestId('hacker-news-filter').click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL(/hacker_news=1/)

    const card = page.getByTestId('news-item-card').filter({ hasText: feedTitle }).first()
    await expect(card).toBeVisible()
    await card.getByRole('link', { name: 'Show more' }).click()
    await expect(page).toHaveURL(url => url.searchParams.get('rss_item') === rssItemId)

    await page
      .getByTestId('rss-feed-item-modal')
      .getByTestId('hacker-news-references-menu-trigger')
      .click()
    const menu = page.getByTestId('hacker-news-references-menu')
    await expect(menu.getByTestId('hacker-news-story-link').first()).toHaveAttribute(
      'href',
      'https://news.ycombinator.com/item?id=4242',
    )
    await expect(menu.getByTestId('hacker-news-comment-link').first()).toHaveAttribute(
      'href',
      'https://news.ycombinator.com/item?id=4343',
    )
  })

  test('opens the stored threads from a list card and keeps the filter on', async ({ page }) => {
    await navigateTo(page, '/news')
    await openFilterMenu(page)
    await page.getByTestId('hacker-news-filter').click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL(/hacker_news=1/)
    await expect(page.getByTestId('filter-menu-trigger')).toHaveAccessibleName('Filters 1')

    const card = page.getByTestId('news-item-card').filter({ hasText: feedTitle }).first()
    await card.getByTestId('hacker-news-references-menu-trigger').click()
    await expect(
      page.getByTestId('hacker-news-references-menu').getByTestId('hacker-news-story-link'),
    ).toHaveAttribute('href', 'https://news.ycombinator.com/item?id=4242')
    await expect(page).not.toHaveURL(/rss_item=/)
  })
})

test('labels post cards with the counts', async ({ page }) => {
  const suffix = randomSuffix()
  const title = `HN references post ${suffix}`
  const author = await createTestUser()
  const urlId = await createTestUrlWithHostname()
  const post = await createTestPost({ user: author, title })
  await insertHackerNewsRelatedUrlsForTest(post.id, author.id, [{ urlId, up: 5 }])
  await setHackerNewsReferenceFlagsForTest([post.id], [])
  const storyId = randomInt(1_000_000_000, 2_000_000_000)
  await insertHackerNewsReferencesForTest({
    url_id: urlId,
    story_count: 1,
    comment_count: 2,
    stories: [
      {
        hacker_news_item_id: storyId,
        points: 17,
        reply_count: 5,
        posted_at: '2026-01-16T00:00:00.000Z',
      },
    ],
    comments: [
      {
        hacker_news_item_id: storyId + 1,
        parent_story_item_id: storyId,
        posted_at: '2026-01-17T00:00:00.000Z',
      },
    ],
  })

  await navigateTo(page, `/user/${author.username}/posts`)
  const label = page
    .getByTestId('post-card-root')
    .filter({ hasText: title })
    .getByTestId('hacker-news-reference-label')
  await expect(label.getByTestId('hacker-news-story-count')).toHaveText('Seen on Hacker News · 1')
  await expect(label.getByTestId('hacker-news-comment-count')).toHaveText('Mentioned · 2')
})

test('bounds the post time range when filtering Hacker News references', async ({ page }) => {
  // ast-grep-ignore: playwright-no-query-string-navigation -- verifies HackerNewsFilterToggle strips a pre-existing stale after cursor from a shared URL while capping time_range and preserving q; /posts uses infinite scroll so no UI control sets ?after=
  await navigateTo(page, '/posts?time_range=all&after=old&q=example')
  const filter = page.getByTestId('hacker-news-filter')
  const timeRange = page.getByTestId('post-time-range-trigger')
  await openFilterMenu(page)
  await filter.click()
  await applyFilterMenu(page)
  await expect(page).toHaveURL(/hacker_news=1/)
  await expect(page).toHaveURL(/time_range=1y/)
  await expect(page).not.toHaveURL(/after=/)
  await expect(page).toHaveURL(/q=example/)

  await openFilterMenu(page)
  await expect(filter).toBeChecked()
  await timeRange.press(' ')
  await expect(page.getByTestId('post-time-range-option-1m')).toBeVisible()
  await expect(page.getByTestId('post-time-range-option-all')).toHaveCount(0)
  await page.getByTestId('post-time-range-option-1m').click()
  await applyFilterMenu(page)
  await expect(page).toHaveURL(/time_range=1m/)

  await openFilterMenu(page)
  await filter.click()
  await expect(filter).not.toBeChecked()
  await timeRange.press(' ')
  await expect(page.getByTestId('post-time-range-option-all')).toBeVisible()
  await page.keyboard.press('Escape')
  await applyFilterMenu(page)
  await expect(page).not.toHaveURL(/hacker_news=1/)
})
