import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { applyFilterMenu, openFilterMenu } from '../../helpers/list-filters.mts'
import { randomSuffix } from '@vouchington/playwright'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import {
  createTestRssFeedItemWithUrl,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { addCategoryToRssFeedItem } from '../../../backend/test-helpers/entities/rss-feed-items.mts'

test('redirects /communities/[slug]/lists to topics tab and removes a seeded list item', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const owner = await withCleanUser(page)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pw-lists-redirect-${suffix}`,
    name: `PW Lists Redirect ${suffix}`,
    visibility: 'public',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })

  const topicName = `PW Lists Topic ${suffix}`
  const topicSlug = `pw-lists-topic-${suffix}`
  const topic = await insertTestTopic(topicName, topicSlug)
  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'topic',
    entityId: topic.id,
    addedById: owner.id,
  })

  await navigateTo(page, `/communities/${community.slug}/lists`)
  await expect(page).toHaveURL(`/communities/${community.slug}/lists/topics`)

  const card = page.getByTestId('community-list-item-card').filter({ hasText: topicName })
  await expect(card).toBeVisible()

  const removeResponsePromise = page.waitForResponse(
    response =>
      response.request().method() === 'DELETE' &&
      response.url().includes(`/api/v1/communities/${community.slug}/list-items/`),
  )
  await card.getByTestId('community-list-item-remove-button').click()
  const removeResponse = await removeResponsePromise
  expect(removeResponse.ok()).toBe(true)

  await expect(card).toHaveCount(0)
  await expect(page.getByTestId('empty-state')).toBeVisible()

  await reloadPage(page)
  await expect(page.getByTestId('empty-state')).toBeVisible()
})

test('displays seeded feed items on /communities/[slug]/news, filters by Sources, and opens item modal', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const owner = await withCleanUser(page)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pw-news-sources-${suffix}`,
    name: `PW News Sources ${suffix}`,
    visibility: 'public',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })

  const topic = await insertTestTopic(`PW News Topic ${suffix}`, `pw-news-topic-${suffix}`)
  const feed = await insertTestRssFeed(topic.id, suffix)
  const item = await createTestRssFeedItemWithUrl(feed.id)
  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'rss_feed',
    entityId: feed.id,
    addedById: owner.id,
  })

  const otherFeedTopic = await insertTestTopic(
    `PW Other Feed Topic ${suffix}`,
    `pw-other-feed-topic-${suffix}`,
  )
  const categoryTopic = await insertTestTopic(
    `PW Category Topic ${suffix}`,
    `pw-category-topic-${suffix}`,
  )
  const categoryFeed = await insertTestRssFeed(otherFeedTopic.id, `${suffix}-topic-only`)
  const categoryItem = await createTestRssFeedItemWithUrl(categoryFeed.id)
  await addCategoryToRssFeedItem(categoryItem.id, categoryTopic.id)
  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'topic',
    entityId: categoryTopic.id,
    addedById: owner.id,
  })

  await navigateTo(page, `/communities/${community.slug}/news`)
  await expect(page.getByTestId('community-nav-news')).toBeVisible()

  const newsCard = page.getByTestId('news-item-card').filter({ hasText: item.title })
  const categoryCard = page.getByTestId('news-item-card').filter({ hasText: categoryItem.title })
  await expect(newsCard).toBeVisible()
  await expect(categoryCard).toBeVisible()

  await openFilterMenu(page)
  const filterTrigger = page.getByTestId('list-filters-path-trigger')
  await expect(filterTrigger).toBeEnabled()
  await filterTrigger.press(' ')
  await page.getByTestId('list-filters-path-option').filter({ hasText: 'Sources' }).click()
  await applyFilterMenu(page)

  await expect(page).toHaveURL(`/communities/${community.slug}/news/sources`)
  await expect(newsCard).toBeVisible()
  await expect(categoryCard).toHaveCount(0)

  await newsCard.getByTestId('news-item-show-more-link').click()
  await expect(page).toHaveURL(new RegExp(`rss_item=${item.id}`))

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(item.title)
})
