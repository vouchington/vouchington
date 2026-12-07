import { it, expect, describe } from 'vitest'
import { addRecentlyViewed, searchRecentlyViewed } from '../index.mts'
import {
  createTestLandingPage,
  createTestTopic,
  createTestUser,
  createTestRssFeedItemWithUrl,
  insertTestPost,
  insertTestRssFeed,
} from '@voucha/test-helpers'

describe('index.all-entity-types.generated', () => {
  // Tests for posts
  it('addRecentlyViewed adds a post to recently viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)

    const postId = await insertTestPost({
      title: `Test Post ${random}`,
      slug: `test-post-${random}`,
      createdById: user!.id,
      markdown: `Test post content ${random}`,
    })
    await addRecentlyViewed(user!.id, user!.id, 'post', postId)
    const viewed = await searchRecentlyViewed('post', user!.id, user!.id)
    expect(viewed).toContain(postId)
  })

  it('addRecentlyViewed maintains order for posts with most recent first', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)

    const post1Id = await insertTestPost({
      title: `Test Post 1 ${random}`,
      slug: `test-post-1-${random}`,
      createdById: user!.id,
      markdown: `Test post 1 ${random}`,
    })
    const post2Id = await insertTestPost({
      title: `Test Post 2 ${random}`,
      slug: `test-post-2-${random}`,
      createdById: user!.id,
      markdown: `Test post 2 ${random}`,
    })
    await addRecentlyViewed(user!.id, user!.id, 'post', post1Id)
    await addRecentlyViewed(user!.id, user!.id, 'post', post2Id)

    const viewed = await searchRecentlyViewed('post', user!.id, user!.id, 100)
    const idx1 = viewed.indexOf(post1Id)
    const idx2 = viewed.indexOf(post2Id)
    expect(idx1).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeLessThan(idx1) // post2 more recent, appears first
  })

  it('searchRecentlyViewed returns empty array when no posts viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const viewed = await searchRecentlyViewed('post', user!.id, user!.id)
    expect(viewed).toEqual([])
  })

  // Tests for rss_feed_items
  it('addRecentlyViewed adds an rss_feed_item to recently viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)

    const topic = await createTestTopic({
      user: user!,
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      hostname: `recent-${random}.example.com`,
    })
    const rssFeedId = await insertTestRssFeed({
      topicId: topic.id,
      title: `Test Feed ${random}`,
    })
    const rssFeedItem = await createTestRssFeedItemWithUrl(rssFeedId)

    await addRecentlyViewed(user!.id, user!.id, 'rss_feed_item', rssFeedItem.id)
    const viewed = await searchRecentlyViewed('rss_feed_item', user!.id, user!.id)
    expect(viewed).toContain(rssFeedItem.id)
  })

  it('addRecentlyViewed maintains order for rss_feed_items with most recent first', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)

    const topic = await createTestTopic({
      user: user!,
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      hostname: `recent-order-${random}.example.com`,
    })
    const rssFeedId = await insertTestRssFeed({
      topicId: topic.id,
      title: `Test Feed ${random}`,
    })
    const rssFeedItem1 = await createTestRssFeedItemWithUrl(rssFeedId)
    const rssFeedItem2 = await createTestRssFeedItemWithUrl(rssFeedId)

    await addRecentlyViewed(user!.id, user!.id, 'rss_feed_item', rssFeedItem1.id)
    await addRecentlyViewed(user!.id, user!.id, 'rss_feed_item', rssFeedItem2.id)

    const viewed = await searchRecentlyViewed('rss_feed_item', user!.id, user!.id, 100)
    const idx1 = viewed.indexOf(rssFeedItem1.id)
    const idx2 = viewed.indexOf(rssFeedItem2.id)
    expect(idx1).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeLessThan(idx1) // rssFeedItem2 more recent, appears first
  })

  it('searchRecentlyViewed returns empty array when no rss_feed_items viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const viewed = await searchRecentlyViewed('rss_feed_item', user!.id, user!.id)
    expect(viewed).toEqual([])
  })

  // Tests for users
  it('addRecentlyViewed adds a user to recently viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const viewedUser = await createTestUser({ administrator: true })
    await addRecentlyViewed(user!.id, user!.id, 'user', viewedUser!.id)
    const viewed = await searchRecentlyViewed('user', user!.id, user!.id)
    expect(viewed).toContain(viewedUser!.id)
  })

  it('addRecentlyViewed maintains order for users with most recent first', async () => {
    const user = await createTestUser({ administrator: true })
    const viewedUser1 = await createTestUser({ administrator: true })
    const viewedUser2 = await createTestUser({ administrator: true })
    await addRecentlyViewed(user!.id, user!.id, 'user', viewedUser1!.id)
    await addRecentlyViewed(user!.id, user!.id, 'user', viewedUser2!.id)

    const viewed = await searchRecentlyViewed('user', user!.id, user!.id, 100)
    const idx1 = viewed.indexOf(viewedUser1!.id)
    const idx2 = viewed.indexOf(viewedUser2!.id)
    expect(idx1).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeLessThan(idx1) // viewedUser2 more recent, appears first
  })

  it('searchRecentlyViewed returns empty array when no users viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const viewed = await searchRecentlyViewed('user', user!.id, user!.id)
    expect(viewed).toEqual([])
  })

  // Test session vs user context
  it('addRecentlyViewed stores session and user context when userId is provided', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      user: user!,
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      hostname: `recent-session-${random}.example.com`,
    })
    const sessionId = user!.id
    const userId = user!.id

    await addRecentlyViewed(sessionId, userId, 'topic', topic.id)

    // Should be able to query by just session
    const viewedBySession = await searchRecentlyViewed('topic', sessionId, null)
    expect(viewedBySession).toContain(topic.id)

    // Should also be able to query by session + user
    const viewedByUser = await searchRecentlyViewed('topic', sessionId, userId)
    expect(viewedByUser).toContain(topic.id)
  })

  // Tests for landing_pages
  it('addRecentlyViewed adds a landing page to recently viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const { landingPageId } = await createTestLandingPage(user!.id, 'Test LP')
    await addRecentlyViewed(user!.id, user!.id, 'landing_page', landingPageId)
    const viewed = await searchRecentlyViewed('landing_page', user!.id, user!.id)
    expect(viewed).toContain(landingPageId)
  })

  it('addRecentlyViewed maintains order for landing pages with most recent first', async () => {
    const user = await createTestUser({ administrator: true })
    const { landingPageId: lp1 } = await createTestLandingPage(user!.id, 'LP 1')
    const { landingPageId: lp2 } = await createTestLandingPage(user!.id, 'LP 2')
    await addRecentlyViewed(user!.id, user!.id, 'landing_page', lp1)
    await addRecentlyViewed(user!.id, user!.id, 'landing_page', lp2)
    const viewed = await searchRecentlyViewed('landing_page', user!.id, user!.id, 100)
    const idx1 = viewed.indexOf(lp1)
    const idx2 = viewed.indexOf(lp2)
    expect(idx1).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeGreaterThanOrEqual(0)
    expect(idx2).toBeLessThan(idx1) // lp2 viewed more recently, should appear first
  })

  it('searchRecentlyViewed returns empty array when no landing pages viewed', async () => {
    const user = await createTestUser({ administrator: true })
    const viewed = await searchRecentlyViewed('landing_page', user!.id, user!.id)
    expect(viewed).toEqual([])
  })
})
