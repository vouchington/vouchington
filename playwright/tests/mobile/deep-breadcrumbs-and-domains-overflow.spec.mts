import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { assertNoHorizontalScroll, randomSuffix } from '@vouchington/playwright'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { upsertTestArticleUrl } from '../../helpers/rss-article-fixture.mts'
import { setTopicHostnameLink } from '../../../backend/services/topics/hostname-link.mts'

const MOBILE_VIEWPORT = { width: 390, height: 844 }

// Seeded entities from playwright-seed-crawlers-and-crawls.mts, playwright-seed-feed-fixtures.mts,
// and playwright-seed-discussion-posts.mts.
const SEEDED_DOMAIN_ID = '019c64e6-1000-7000-b000-000000000001'
const DEEP_BREADCRUMB_ROUTES: ReadonlyArray<{ title: string; path: string }> = [
  {
    title: 'experience detail page breadcrumbs stay within 390px',
    path: '/experience/019c64e6-f720-7003-a003-000000000001',
  },
  {
    title: 'discussion detail page breadcrumbs stay within 390px',
    path: '/discussion/019c64e6-f720-7001-a001-000000000001',
  },
  {
    title: 'discussion comment page breadcrumbs stay within 390px',
    path: '/discussion/019c64e6-f720-7001-a001-000000000001/comment/019c64e6-f730-7001-8001-000000000001',
  },
  {
    title: 'review detail page breadcrumbs stay within 390px',
    path: '/review/019c64e6-f720-7002-a002-000000000001',
  },
]

test.describe('390px horizontal overflow regression (#7112)', () => {
  test('seeded domain detail page with RSS feed and top URLs fits within 390px', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT)
    await navigateTo(page, `/domain/${SEEDED_DOMAIN_ID}`)

    await expect(page.getByTestId('breadcrumb-nav')).toBeVisible()
    await expect(page.getByTestId('domain-detail-heading')).toBeVisible()
    await expect(page.getByTestId('domain-rss-feed-url').first()).toBeVisible()
    await expect(page.getByTestId('domain-url-link').first()).toBeVisible()
    await assertNoHorizontalScroll(page)
  })

  for (const route of DEEP_BREADCRUMB_ROUTES) {
    test(route.title, async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORT)
      await navigateTo(page, route.path)

      await expect(page.getByTestId('breadcrumb-nav')).toBeVisible()
      await assertNoHorizontalScroll(page)
    })
  }

  test('long hostname on /domains and long URLs on /domain/[id] stay within 390px', async ({
    page,
  }) => {
    const suffix = `mobile-overflow-long-subdomain-hostname-${randomSuffix()}`
    const topic = await insertTestTopic(
      `Mobile Overflow Source ${suffix}`,
      `mobile-overflow-${suffix}`,
      'rss_feed',
    )
    const feed = await insertTestRssFeed(topic.id, suffix)
    await setTopicHostnameLink(topic.id, feed.hostnameId)
    const longPathname = `/2026/12/01/extremely-long-article-pathname-with-no-whitespace-${suffix}`
    await upsertTestArticleUrl({
      url: `https://${feed.hostname}${longPathname}`,
      hostnameId: feed.hostnameId,
      pathname: longPathname,
    })

    await page.setViewportSize(MOBILE_VIEWPORT)
    await navigateTo(page, '/domains')

    await page.getByTestId('domains-search-input').fill(feed.hostname)
    await page.getByTestId('domains-search-submit').click()
    await expect(page).toHaveURL(/query=/)

    const hostnameLink = page
      .getByTestId('domains-list-hostname-link')
      .filter({ hasText: feed.hostname })
    await expect(hostnameLink).toBeVisible()
    await assertNoHorizontalScroll(page)

    await hostnameLink.click()
    await expect(page.getByTestId('domain-detail-heading')).toHaveText(feed.hostname)
    await expect(page.getByTestId('domain-rss-feed-url').first()).toBeVisible()
    await expect(
      page.getByTestId('domain-url-link').filter({ hasText: longPathname }),
    ).toBeVisible()
    await assertNoHorizontalScroll(page)
  })
})

test('long linked topic fits on the domains list and detail at 320px', async ({ page }) => {
  const suffix = randomSuffix()
  const name = `LongTopic${'WithoutSpaces'.repeat(6)}${suffix}`
  const topic = await insertTestTopic(name, `long-topic-${suffix}`, 'rss_feed')
  const feed = await insertTestRssFeed(topic.id, suffix)
  await setTopicHostnameLink(topic.id, feed.hostnameId)

  await page.setViewportSize({ width: 320, height: 844 })
  await navigateTo(page, '/domains')
  await page.getByTestId('domains-search-input').fill(feed.hostname)
  await page.getByTestId('domains-search-submit').click()
  await expect(page).toHaveURL(url => url.searchParams.get('query') === feed.hostname)
  const label = page.getByTestId('topic-label').filter({ hasText: name })
  await expect(label).toBeVisible()
  await assertNoHorizontalScroll(page)

  await page.getByTestId('domains-list-hostname-link').filter({ hasText: feed.hostname }).click()
  await expect(page.getByTestId('domain-detail-heading')).toHaveText(feed.hostname)
  await expect(label).toBeVisible()
  await assertNoHorizontalScroll(page)
})
