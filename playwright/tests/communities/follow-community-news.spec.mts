import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import {
  expectActiveFeedSubFilter,
  getFeedSubFilterTab,
  selectFeedSubFilter,
} from '../../helpers/feed-navigation.mts'
import {
  createTestUser,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
  insertTestCommunity,
  insertTestCommunityListItem,
} from '../../../backend/test-helpers/index.mts'

test('following community news adds its articles without joining', async ({
  page,
  withMonitoredPage,
}) => {
  const reader = await withCleanUser(page)
  const owner = await createTestUser()
  const community = await insertTestCommunity({
    createdById: owner.id,
    visibility: 'public',
    list_type: 'follow',
  })
  const feedId = await createTestRssFeedWithTiming((await createTestTopic()).id)
  const item = await createTestRssFeedItemWithUrl(feedId)
  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'rss_feed',
    entityId: feedId,
    addedById: owner.id,
  })

  await navigateTo(page, `/communities/${community.slug}`)
  // The follow label is optimistic. The separate News page reads the saved relation.
  const followed = page.waitForResponse(
    response =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname ===
        `/api/v1/bookmarks/community/${community.id}/proxy_follow`,
  )
  await page.getByRole('button', { name: 'Follow community news', exact: true }).click()
  expect((await followed).ok()).toBe(true)
  await expect(
    page.getByRole('button', { name: 'Following community news', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeVisible()

  await withMonitoredPage(async news => {
    await news.setViewportSize({ width: 390, height: 844 })
    await loginAsUser(news, reader.id)
    await navigateTo(news, '/feed/news')
    const card = news.getByTestId('news-item-card').filter({ hasText: item.title })
    await expect(card).toBeVisible()
    await selectFeedSubFilter(news, 'Communities')
    await expect(news).toHaveURL('/feed/news/communities')
    await expectActiveFeedSubFilter(news, 'Communities')
    const activeTab = getFeedSubFilterTab(news, 'Communities')
    await expect(activeTab).toBeInViewport({ ratio: 1 })
    await expect(activeTab).toHaveCSS('font-size', '14px')
    await expect(news.getByRole('button', { name: 'Add News Source' })).toHaveCount(0)
    await expect(news.getByTestId('feed-view-toggle-trigger')).toBeEnabled()
    await expect(card).toBeVisible()
  })
})
