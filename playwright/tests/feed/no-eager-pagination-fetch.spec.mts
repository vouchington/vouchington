/**
 * Regression test: InfiniteScroll must not fetch the second page on initial
 * page load before the user has scrolled.
 *
 * Previously, the IntersectionObserver fired immediately when the sentinel was
 * in the viewport on mount (e.g. story clustering reduces 25 raw items to ~6-10
 * visible clusters, leaving the sentinel just barely on-screen). The fix gates
 * the IO callback behind a one-shot scroll listener: onLoadMore is only called
 * after the user has scrolled at least once.
 */
import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { createHash } from 'node:crypto'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  forceMainScrollableBeforeHydration,
  randomSuffix,
  scrollToLoadMore,
} from '@vouchington/playwright'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestRssFeedItem } from '../../../backend/test-helpers/entities/rss-feed-items.mts'
import { getRssFeedItemFeedIds } from '../../../backend/services/feeds/rss-feed-items/get-ids.mts'
import { followRssFeed } from '../../../backend/test-helpers/entities/test-entities.mts'
import {
  createTestTopic,
  createTestUser,
  insertTestUrl,
} from '../../../backend/test-helpers/index.mts'

// Must exceed FEED_PAGE_LIMIT (25) to ensure has_next_page is true
const ITEM_COUNT = 30

function isFollowRssFeedsNextPageUrl(rawUrl: string): boolean {
  const url = new URL(rawUrl)
  return (
    url.pathname === '/api/v1/feeds/rss_feed_items/follow_rss_feeds' &&
    url.searchParams.has('after')
  )
}

async function attachSourcesFeedPaginationSpy(page: Page, userId: string): Promise<string[]> {
  await loginAsUser(page, userId)

  const paginatedRequests: string[] = []
  await page.route('**/api/v1/feeds/rss_feed_items/**', route => {
    const requestUrl = route.request().url()
    if (isFollowRssFeedsNextPageUrl(requestUrl)) {
      paginatedRequests.push(requestUrl)
    }
    return route.continue()
  })
  return paginatedRequests
}

async function keepSentinelInViewportWhilePageScrollable(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 8000 })
  await page.addInitScript(() => {
    localStorage.setItem('feed-style', 'compact')
    const styleId = 'pw-in-viewport-sentinel-scrollable'
    const installStyle = () => {
      if (document.getElementById(styleId)) return
      const styleRoot = document.head ?? document.documentElement
      if (!styleRoot) return
      const style = document.createElement('style')
      style.id = styleId
      // Keep Load more inside the initial viewport while scrollHeight > innerHeight keeps the
      // short-page auto-load escape hatch closed (hasScrolledRef stays false).
      style.textContent = 'main { padding-bottom: 9000px !important; }'
      styleRoot.append(style)
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', installStyle, { once: true })
    }
    installStyle()
  })
}

function waitForFollowRssFeedsNextPage(page: Page) {
  return page.waitForResponse(
    response => isFollowRssFeedsNextPageUrl(response.url()) && response.status() === 200,
  )
}

test.describe('InfiniteScroll — no eager second-page fetch on initial load', () => {
  let testUserId: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    const testUser = await createTestUser({ username: `pw-scroll-feed-user-${suffix}` })
    if (!testUser) throw new Error('createTestUser returned null')
    testUserId = testUser.id

    const topic = await createTestTopic({
      user: testUser,
      name: `PW Scroll Feed Topic ${suffix}`,
      slug: `pw-scroll-feed-topic-${suffix}`,
      topic_type: 'topic',
    })

    const feed = await insertTestRssFeed(topic.id, `scroll-feed-${suffix}`)
    await followRssFeed(testUser, feed.id)

    // Insert ITEM_COUNT items so the feed response has has_next_page = true
    for (let i = 0; i < ITEM_COUNT; i++) {
      const pathname = `/scroll-article-${suffix}-${i}.html`
      const url = `https://${feed.hostname}${pathname}`
      const urlId = await insertTestUrl({ url, hostnameId: feed.hostnameId })

      const guid = `pw-scroll-item-${suffix}-${i}`
      const contentSha256 = createHash('sha256').update(guid).digest()
      await insertTestRssFeedItem({
        rssFeedId: feed.id,
        urlId,
        guid,
        itemData: {
          title: `Scroll Test Article ${i} — ${suffix}`,
          link: url,
          description: `Test article ${i} for no-eager-fetch regression`,
          pub_date: new Date(Date.now() - i * 60_000).toISOString(),
        },
        contentSha256,
      })
    }

    const seededPage = await getRssFeedItemFeedIds(testUser, {
      feed_type: 'follow_rss_feeds',
      limit: 25,
    })
    expect(seededPage.page_info.has_next_page).toBe(true)
    expect(seededPage.page_info.end_cursor).not.toBeNull()
  })

  test('does not fetch page 2 on initial load, then loads page 2 on scroll', async ({ page }) => {
    await forceMainScrollableBeforeHydration(page)
    const paginatedRequests = await attachSourcesFeedPaginationSpy(page, testUserId)

    await navigateTo(page, '/feed/news/sources')

    const cards = page.getByTestId('news-item-card')
    await expect(cards.first()).toBeVisible()
    // Sentinel being present confirms has_next_page=true (30 items > FEED_PAGE_LIMIT)
    await expect(page.getByTestId('paginated-list-continuation')).toBeVisible()
    // requestIdleCallback fires after all pending microtasks and RAF callbacks
    await waitForBelowFoldHydration(page)

    expect(
      paginatedRequests,
      `Expected no second-page fetches on initial load, but got:\n${paginatedRequests.join('\n')}`,
    ).toHaveLength(0)

    const initialCount = await cards.count()
    expect(initialCount).toBeGreaterThan(0)
    expect(initialCount).toBeLessThan(ITEM_COUNT)

    const nextPageResponse = waitForFollowRssFeedsNextPage(page)
    await scrollToLoadMore(page, { sentinelTestId: 'paginated-list-continuation' })
    await nextPageResponse

    expect(paginatedRequests).toHaveLength(1)
    await expect(cards.nth(initialCount)).toBeVisible()
    await expect(cards).toHaveCount(ITEM_COUNT)
    await expect(page.getByTestId('paginated-list-continuation')).toBeHidden()
  })

  test('clicking Load more fetches page 2 after initial load stays on page 1', async ({ page }) => {
    await keepSentinelInViewportWhilePageScrollable(page)
    const paginatedRequests = await attachSourcesFeedPaginationSpy(page, testUserId)

    await navigateTo(page, '/feed/news/sources')

    const cards = page.getByTestId('news-item-card')
    await expect(cards.first()).toBeVisible()
    await expect(page.getByTestId('paginated-list-continuation')).toBeVisible()
    await waitForBelowFoldHydration(page)

    expect(
      paginatedRequests,
      `Expected no second-page fetches on initial load, but got:\n${paginatedRequests.join('\n')}`,
    ).toHaveLength(0)

    const loadMoreButton = page.getByTestId('paginated-list-footer-load-more')
    await expect(loadMoreButton).toBeInViewport()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    const nextPageResponse = waitForFollowRssFeedsNextPage(page)
    await loadMoreButton.click()
    await nextPageResponse

    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(paginatedRequests).toHaveLength(1)
    await expect(cards).toHaveCount(ITEM_COUNT)
  })
})
