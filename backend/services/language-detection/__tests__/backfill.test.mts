import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  createTestTopic,
  createRandomString,
  insertTestRssFeed,
  insertTestRssFeedItem,
  insertLanguageDetectionCommunityForTest,
  insertLanguageDetectionCrawlForTest,
  insertLanguageDetectionUserForTest,
  setRssFeedItemLanguageInputShaForTest,
  updateUserMarkdownForLanguageDetectionForTest,
} from '@voucha/test-helpers'
import { addUrl } from '@services/urls'
import type { PrivateUser } from '@services/users/types'
import {
  streamRssFeedItemsNeedingLanguageDetection,
  streamCrawlsNeedingLanguageDetection,
  streamCommunitiesNeedingLanguageDetection,
  streamUsersNeedingLanguageDetection,
} from '../backfill.mts'

import { drainStream } from '../../../test-helpers/language-backfill-stream.mts'

describe('language-detection backfill streams', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  describe('streamRssFeedItemsNeedingLanguageDetection', () => {
    it('includes non-deleted rss_feed_items with null or stale sha', async () => {
      const random = createRandomString(10)
      const topic = await createTestTopic()
      const feedId = await insertTestRssFeed({ topicId: topic.id, title: `Feed ${random}` })
      const urlObj = await addUrl(null, `https://rss-${random}.example.com/item1`)
      const contentSha = Buffer.alloc(32, 0)

      const itemId = await insertTestRssFeedItem({
        rssFeedId: feedId,
        urlId: urlObj!.id,
        guid: `guid-needs-${random}`,
        itemData: { title: `Item ${random}`, description: 'Some content' },
        contentSha256: contentSha,
      })

      const urlObj2 = await addUrl(null, `https://rss-${random}.example.com/item2`)
      const itemDoneId = await insertTestRssFeedItem({
        rssFeedId: feedId,
        urlId: urlObj2!.id,
        guid: `guid-done-${random}`,
        itemData: { title: `Done Item ${random}`, description: 'Done content' },
        contentSha256: contentSha,
      })
      await setRssFeedItemLanguageInputShaForTest(itemDoneId, Buffer.alloc(32, 2))

      const { ids } = await drainStream(
        streamRssFeedItemsNeedingLanguageDetection([itemId, itemDoneId]),
      )
      expect(ids.has(itemId)).toBe(true)
      expect(ids.has(itemDoneId)).toBe(true)
    })
  })

  describe('streamCrawlsNeedingLanguageDetection', () => {
    it('includes completed crawls with detector input and null or stale sha', async () => {
      const random = createRandomString(10)

      const crawlId = await insertLanguageDetectionCrawlForTest({
        hostname: `crawl-${random}.example.com`,
        url: `https://crawl-${random}.example.com/page`,
        markdown: 'Some crawl markdown content',
      })
      const titleOnlyId = await insertLanguageDetectionCrawlForTest({
        hostname: `crawl-title-${random}.example.com`,
        url: `https://crawl-title-${random}.example.com/page`,
        markdown: '',
        title: 'Title-only crawl',
      })
      const langOnlyId = await insertLanguageDetectionCrawlForTest({
        hostname: `crawl-lang-${random}.example.com`,
        url: `https://crawl-lang-${random}.example.com/page`,
        markdown: '',
        language: 'fr',
      })
      const crawlDoneId = await insertLanguageDetectionCrawlForTest({
        hostname: `crawl-done-${random}.example.com`,
        url: `https://crawl-done-${random}.example.com/page`,
        markdown: 'Done crawl content',
        inputSha256: Buffer.alloc(32, 3),
      })

      const { ids } = await drainStream(
        streamCrawlsNeedingLanguageDetection([crawlId, titleOnlyId, langOnlyId, crawlDoneId]),
      )
      expect(ids.has(crawlId)).toBe(true)
      expect(ids.has(titleOnlyId)).toBe(true)
      expect(ids.has(langOnlyId)).toBe(true)
      expect(ids.has(crawlDoneId)).toBe(true)
    })
  })

  describe('streamCommunitiesNeedingLanguageDetection', () => {
    it('includes non-deleted communities with null or stale sha', async () => {
      const random = createRandomString(10)

      const communityId = await insertLanguageDetectionCommunityForTest({
        createdById: user.id,
        name: `Lang Det Community ${random}`,
        slug: `lang-det-comm-${random}`,
      })

      const doneCommunityId = await insertLanguageDetectionCommunityForTest({
        createdById: user.id,
        name: `Done Community ${random}`,
        slug: `done-comm-${random}`,
        inputSha256: Buffer.alloc(32, 4),
      })

      const { ids } = await drainStream(
        streamCommunitiesNeedingLanguageDetection([communityId, doneCommunityId]),
      )
      expect(ids.has(communityId)).toBe(true)
      expect(ids.has(doneCommunityId)).toBe(true)
    })

    it('excludes soft-deleted communities', async () => {
      const random = createRandomString(10)
      const deletedId = await insertLanguageDetectionCommunityForTest({
        createdById: user.id,
        name: `Deleted Comm ${random}`,
        slug: `deleted-comm-${random}`,
        deleted: true,
      })

      const { ids } = await drainStream(streamCommunitiesNeedingLanguageDetection([deletedId]))
      expect(ids.has(deletedId)).toBe(false)
    })
  })

  describe('streamUsersNeedingLanguageDetection', () => {
    it('stops at the retained UUIDv7 sweep bound', async () => {
      const id = await insertLanguageDetectionUserForTest({
        username: `language-snapshot-${createRandomString(10)}`,
        markdown: 'An English profile created after the previous sweep began.',
      })

      const priorSweep = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      const { ids: pastIds } = await drainStream(
        streamUsersNeedingLanguageDetection([id], undefined, 1, priorSweep),
      )
      expect(pastIds.has(id)).toBe(false)

      const { ids: currentIds } = await drainStream(
        streamUsersNeedingLanguageDetection([id], undefined, 1),
      )
      expect(currentIds.has(id)).toBe(true)
    })

    it('includes users with non-empty bio and null or stale sha; excludes empty bio', async () => {
      const random = createRandomString(10)

      // User with bio, no sha → needs detection
      const bioUserId = await updateUserMarkdownForLanguageDetectionForTest(
        user.id,
        'My bio for lang detection test',
      )

      // User with bio AND sha → done
      const doneUserId = await insertLanguageDetectionUserForTest({
        username: `user-done-${random}`,
        markdown: 'Bio that is done',
        inputSha256: Buffer.alloc(32, 5),
      })

      // User with no bio → excluded
      const noBioUserId = await insertLanguageDetectionUserForTest({
        username: `user-nobio-${random}`,
      })

      const { ids } = await drainStream(
        streamUsersNeedingLanguageDetection([bioUserId, doneUserId, noBioUserId]),
      )
      expect(ids.has(bioUserId)).toBe(true)
      expect(ids.has(doneUserId)).toBe(true)
      expect(ids.has(noBioUserId)).toBe(false)
    })
  })
})
