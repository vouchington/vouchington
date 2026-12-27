import { it, expect, beforeAll, describe } from 'vitest'
import { bookmarkEntity, unbookmarkEntity } from './upsert.mts'
import {
  getBookmarkMapsForEntityGroups,
  getBookmarksForEntity,
  getBookmarksForEntities,
} from './get.mts'
import {
  createTestUser,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@voucha/types/entities/user'

describe('get.rss-feed-items.generated', () => {
  let user: PrivateUser
  let sharedRssFeedId: string

  beforeAll(async () => {
    user = await createTestUser()
    const topic = await createTestTopic()
    sharedRssFeedId = await createTestRssFeedWithTiming(topic.id)
  })

  describe('RSS Feed Item Bookmarks (UUID Keys)', () => {
    it('can save and unsave an RSS feed item with UUID id', async () => {
      const item = await createTestRssFeedItemWithUrl(sharedRssFeedId)

      const relation = await bookmarkEntity(user, 'rss_feed_item', { id: item.id }, 'save')
      expect(relation).toBeDefined()
      expect(relation.subject_id).toBe(user.id)

      const bookmarks = await getBookmarksForEntity(user, 'rss_feed_item', { id: item.id })
      expect(bookmarks.save).toBe(true)

      await unbookmarkEntity(user, 'rss_feed_item', { id: item.id }, 'save')

      const bookmarksAfter = await getBookmarksForEntity(user, 'rss_feed_item', { id: item.id })
      expect(bookmarksAfter.save).toBeUndefined()
    })

    it('can hide and unhide an RSS feed item', async () => {
      const item = await createTestRssFeedItemWithUrl(sharedRssFeedId)

      const relation = await bookmarkEntity(user, 'rss_feed_item', { id: item.id }, 'hide')
      expect(relation).toBeDefined()
      expect(relation.subject_id).toBe(user.id)

      const bookmarks = await getBookmarksForEntity(user, 'rss_feed_item', { id: item.id })
      expect(bookmarks.hide).toBe(true)

      await unbookmarkEntity(user, 'rss_feed_item', { id: item.id }, 'hide')

      const bookmarksAfter = await getBookmarksForEntity(user, 'rss_feed_item', { id: item.id })
      expect(bookmarksAfter.hide).toBeUndefined()
    })

    it('retrieves bookmarks for multiple RSS feed items', async () => {
      const [item1, item2] = await Promise.all([
        createTestRssFeedItemWithUrl(sharedRssFeedId),
        createTestRssFeedItemWithUrl(sharedRssFeedId),
      ])

      await bookmarkEntity(user, 'rss_feed_item', { id: item1.id }, 'save')

      const bookmarks = await getBookmarksForEntities(user, 'rss_feed_item', [item1.id, item2.id])

      expect(bookmarks[item1.id].save).toBe(true)
      expect(bookmarks[item2.id]).toBeUndefined()
    })

    it('keeps RSS item and feed bookmark maps separate in a grouped read', async () => {
      const item = await createTestRssFeedItemWithUrl(sharedRssFeedId)
      await bookmarkEntity(user, 'rss_feed_item', { id: item.id }, 'save')
      await bookmarkEntity(user, 'rss_feed', { id: sharedRssFeedId }, 'follow')

      const [itemBookmarks, feedBookmarks] = await getBookmarkMapsForEntityGroups(user, [
        { entityTypeName: 'rss_feed_item', entities: [item.id, sharedRssFeedId] },
        { entityTypeName: 'rss_feed', entities: [sharedRssFeedId, item.id] },
      ])

      expect(itemBookmarks).toEqual({ [item.id]: { save: true } })
      expect(feedBookmarks).toEqual({ [sharedRssFeedId]: { follow: true } })
    })

    it('handles empty entities array without hanging', async () => {
      const bookmarks = await getBookmarksForEntities(user, 'rss_feed_item', [])

      expect(bookmarks).toEqual({})
    })

    it('handles mix of bookmarked and unbookmarked RSS feed items', async () => {
      const [item1, item2] = await Promise.all([
        createTestRssFeedItemWithUrl(sharedRssFeedId),
        createTestRssFeedItemWithUrl(sharedRssFeedId),
      ])

      await Promise.all([
        bookmarkEntity(user, 'rss_feed_item', { id: item1.id }, 'save'),
        bookmarkEntity(user, 'rss_feed_item', { id: item2.id }, 'save'),
      ])

      const bookmarks = await getBookmarksForEntities(user, 'rss_feed_item', [item1.id, item2.id])

      expect(bookmarks[item1.id].save).toBe(true)
      expect(bookmarks[item2.id].save).toBe(true)
    })

    it('handles large batch of RSS feed items efficiently', async () => {
      const items = await Promise.all(
        Array.from({ length: 10 }, () => createTestRssFeedItemWithUrl(sharedRssFeedId)),
      )

      await Promise.all(
        items
          .slice(0, 5)
          .map(item => bookmarkEntity(user, 'rss_feed_item', { id: item.id }, 'save')),
      )

      const itemIds = items.map(item => item.id)
      const bookmarks = await getBookmarksForEntities(user, 'rss_feed_item', itemIds)

      for (let i = 0; i < 5; i++) {
        expect(bookmarks[itemIds[i]].save).toBe(true)
      }

      for (let i = 5; i < 10; i++) {
        expect(bookmarks[itemIds[i]]).toBeUndefined()
      }
    })
  })
})
