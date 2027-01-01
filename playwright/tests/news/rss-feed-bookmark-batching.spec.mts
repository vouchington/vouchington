import { upsertRecentlyViewed } from '../../../backend/services/recently-viewed/store.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { createHash } from 'node:crypto'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { applyFilterMenu, openFilterMenu } from '../../helpers/list-filters.mts'
import { randomSuffix } from '@vouchington/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { searchNews } from '../../helpers/search-news.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import {
  cleanupTestRssFeedFixture,
  upsertTestArticleUrl,
} from '../../helpers/rss-article-fixture.mts'
import { insertTestRssFeedItem } from '../../../backend/test-helpers/entities/rss-feed-items.mts'
import {
  createTestStoryMembers,
  setTestStoryMemberTitle,
} from '../../../backend/test-helpers/entities/story-member-pages.mts'

// Old enough that no other test meets this article at the top of /news, where cleanup would delete
// it while that test is using it.
const PUBLISHED = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000)

let articleTitle = ''
let feedId = ''
let rssItemId = ''
let topicId = ''
let urlId = ''

test.describe('News page RSS feed bookmark batching', () => {
  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    articleTitle = `PW Bookmark Batch Article ${suffix}`

    const topic = await insertTestTopic(
      `Bookmark Batch Topic ${suffix}`,
      `pw-bookmark-batch-${suffix}`,
    )
    topicId = topic.id

    const feed = await insertTestRssFeed(topic.id, suffix)
    feedId = feed.id

    const guid = `pw-bookmark-batch-${suffix}`
    const articleUrl = `https://${feed.hostname}/${guid}`
    urlId = await upsertTestArticleUrl({
      url: articleUrl,
      hostnameId: feed.hostnameId,
      pathname: `/${guid}`,
    })

    rssItemId = await insertTestRssFeedItem({
      rssFeedId: feed.id,
      urlId,
      guid,
      itemData: {
        title: articleTitle,
        link: articleUrl,
        guid,
        isoDate: PUBLISHED.toISOString(),
      },
      contentSha256: createHash('sha256').update(guid).digest(),
    })
  })

  test.afterAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    await cleanupTestRssFeedFixture({
      feedId,
      rssItemId,
      topicId,
      urlId,
      deleteItemSource: true,
      errorContext: 'rss-feed-bookmark-batching cleanup failed',
    })
  })

  test('reopens a viewed article from the news aside', async ({ page }) => {
    const user = await withCleanUser(page)
    await upsertRecentlyViewed('rss_feed_item', rssItemId, null, user.id)
    await navigateTo(page, '/news')
    const aside = page.getByTestId('recently-viewed-news')
    await expect(aside.getByRole('link', { name: 'View all' })).toHaveAttribute(
      'href',
      '/my/news-items/viewed',
    )
    await aside.getByRole('link', { name: articleTitle }).click()
    await expect(page.getByTestId('rss-feed-item-modal')).toContainText(articleTitle)
  })

  test('marks an opened article read and omits it from the unread view', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/news')
    await searchNews(page, articleTitle)

    const card = page.getByTestId('news-item-card').filter({ hasText: articleTitle })
    await expect(card).toBeVisible()
    await expect(card).not.toHaveAttribute('data-read', 'true')

    const markedRead = page.waitForResponse(
      response =>
        response.request().method() === 'PUT' &&
        new URL(response.url()).pathname === `/api/v1/bookmarks/rss_feed_item/${rssItemId}/read` &&
        response.ok(),
    )
    await card.getByTestId('news-item-show-more-link').click()
    const dialog = page.getByTestId('rss-feed-item-modal')
    await expect(dialog).toContainText(articleTitle)
    await markedRead
    await expect(dialog.getByTestId('mark-unread')).toHaveAccessibleName('Mark unread')

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(card).toHaveAttribute('data-read', 'true')
    await openFilterMenu(page)
    const unreadFilter = page.getByTestId('unread-filter')
    await expect(unreadFilter).toHaveAccessibleName('Unread only')
    await unreadFilter.click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL(url => url.searchParams.get('unread') === '1')
    await expect(card).toHaveCount(0)
  })

  test.describe('Mark unread recovery', () => {
    test.use({ allowErrorToasts: 'The first clear is refused so the reader can try again.' })

    test('locks the action until the clear settles and allows a retry', async ({ page }) => {
      await withCleanUser(page)
      await navigateTo(page, '/news')
      await searchNews(page, articleTitle)
      const card = page.getByTestId('news-item-card').filter({ hasText: articleTitle })
      await card.getByTestId('news-item-show-more-link').click()
      const dialog = page.getByTestId('rss-feed-item-modal')
      const action = dialog.getByTestId('mark-unread')
      await expect(action).toBeEnabled()
      const gate = Promise.withResolvers<void>()
      const endpoint = `**/api/v1/bookmarks/rss_feed_item/${rssItemId}/read`
      await page.route(
        endpoint,
        async route => {
          await gate.promise
          await route.fulfill({ status: 409, json: { error: 'Conflict' } })
        },
        { times: 1 },
      )
      const rejected = page.waitForResponse(endpoint)
      try {
        await action.click()
        await expect(action).toBeDisabled()
        await expect(action).toHaveAttribute('aria-busy', 'true')
      } finally {
        gate.resolve()
      }
      expect((await rejected).status()).toBe(409)
      await expect(action).toBeEnabled()
      const cleared = page.waitForResponse(endpoint)
      await action.click()
      expect((await cleared).ok()).toBe(true)
      await expect(action).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(card).not.toHaveAttribute('data-read', 'true')
      await reloadPage(page)
      await expect(card).toBeVisible()
      await expect(card).not.toHaveAttribute('data-read', 'true')
    })
  })

  test('keeps full articles after reload and remembers the items scrolled past', async ({
    page,
  }) => {
    // Other workers can publish between switching to inline and filtering to unread.
    // Keep a short first article and enough results below it to scroll its end off screen.
    const title = `Inline reading ${randomSuffix()}`
    const ids = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const { itemIds } = await createTestStoryMembers(1)
        const id = itemIds[0]!
        await setTestStoryMemberTitle(id, title)
        return id
      }),
    )
    await withCleanUser(page)
    await navigateTo(page, '/news')
    await searchNews(page, title)
    const trigger = page.getByTestId('feed-view-toggle-trigger')
    await trigger.click()
    await page.getByTestId('feed-view-toggle-inline').click()
    await expect(page).toHaveURL(url => url.searchParams.get('reading') === 'inline')
    const first = page.getByTestId('inline-news-item').first()
    await expect(first).toBeVisible()
    await expect(first).not.toHaveAttribute('data-read', 'true')
    const firstId = await first.getAttribute('data-rss-item-id')
    expect(ids).toContain(firstId)
    await openFilterMenu(page)
    await page.getByTestId('unread-filter').click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL(url => url.searchParams.get('unread') === '1')
    const item = page
      .getByTestId('inline-news-item')
      .and(page.locator(`[data-rss-item-id="${firstId}"]`))
    await expect(first).toHaveAttribute('data-rss-item-id', firstId!)
    await expect(item).toBeVisible()
    await expect(item).toBeInViewport()
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 180)
        return item.getAttribute('data-read')
      })
      .toBe('true')
    // The current unread page keeps the item after the bookmark succeeds.
    await expect(item).toHaveCount(1)
    await openFilterMenu(page)
    await page.getByTestId('unread-filter').click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL(url => !url.searchParams.has('unread'))
    await reloadPage(page)
    await expect(item).toHaveAttribute('data-read', 'true')
  })

  test('batches feed bookmarks on /news and persists saving and unsaving an article', async ({
    page,
  }) => {
    await withCleanUser(page)

    const individualBookmarkRequests: string[] = []
    await page.route('**/api/v1/bookmarks/rss_feed/**', route => {
      individualBookmarkRequests.push(route.request().url())
      return route.continue()
    })

    await navigateTo(page, '/news')

    await expect(page.getByTestId('news-item-card').first()).toBeVisible()
    await expect(page.getByTestId('source-subscribe-news')).toHaveCount(0)

    const apiBody = (await page.evaluate(async () => {
      const response = await fetch('/api/v1/rss-feed-items')
      return response.json() as Promise<{ rss_feed_bookmarks?: unknown }>
    })) as { rss_feed_bookmarks?: unknown }
    expect(apiBody.rss_feed_bookmarks).toBeDefined()

    await searchNews(page, articleTitle)

    expect(
      individualBookmarkRequests,
      `Expected zero individual /api/v1/bookmarks/rss_feed/ calls but got:\n${individualBookmarkRequests.join('\n')}`,
    ).toHaveLength(0)

    const card = page.getByTestId('news-item-card').filter({ hasText: articleTitle }).first()
    await expect(card).toBeVisible()

    const saveButton = card.getByTestId('save-button')
    const saveResponse = page.waitForResponse(
      response =>
        response.request().method() === 'PUT' &&
        /\/api\/v1\/bookmarks\/rss_feed_item\/[^/]+\/save/.test(response.url()) &&
        response.status() < 400,
    )
    await saveButton.click()
    await saveResponse
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')

    await page.getByTestId('sidebar-nav-my-news-items-saved').click()
    await expect(page).toHaveURL('/my/news-items/saved')
    await expect(page.getByTestId('my-news-items-saved-page')).toBeVisible()

    const savedCard = page.getByTestId('news-item-card').filter({ hasText: articleTitle })
    await expect(savedCard).toBeVisible()

    await reloadPage(page)
    await expect(savedCard).toBeVisible()

    const unsaveResponse = page.waitForResponse(
      response =>
        response.request().method() === 'DELETE' &&
        /\/api\/v1\/bookmarks\/rss_feed_item\/[^/]+\/save/.test(response.url()) &&
        response.status() < 400,
    )
    await page.getByTestId('relation-management-action').first().click()
    await unsaveResponse
    await expect(savedCard).toHaveCount(0)
  })
})
