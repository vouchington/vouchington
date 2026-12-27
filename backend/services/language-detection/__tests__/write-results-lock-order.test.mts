import { describe, expect, it } from 'vitest'
import { addUrl } from '@services/urls'
import {
  beginTransaction,
  createRandomString,
  createTestTopic,
  getLanguageDetectionStateForTest,
  insertTestRssFeed,
  insertTestRssFeedItem,
} from '@voucha/test-helpers'
import { tryLockRssFeedItemForTest } from '@voucha/test-helpers/rss-feed-item-row-lock'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { writeLanguageDetectionResults } from '../write-results.mts'

describe('writeLanguageDetectionResults', () => {
  it('locks RSS items in id order so overlapping batches cannot deadlock', async () => {
    const suffix = createRandomString(10)
    const topic = await createTestTopic()
    const rssFeedId = await insertTestRssFeed({ topicId: topic.id, title: `Lock order ${suffix}` })
    const data = { title: 'Lock order' }
    const insertedIds = await Promise.all(
      ['a', 'b'].map(async name => {
        const url = await addUrl(null, `https://rss-lock-${name}-${suffix}.example.com/item`)
        return insertTestRssFeedItem({
          rssFeedId,
          urlId: url!.id,
          guid: `guid-lock-${name}-${suffix}`,
          itemData: data,
          contentSha256: Buffer.alloc(32, 0),
        })
      }),
    )
    const [lowId, highId] = insertedIds.toSorted()

    await using holder = await beginTransaction()
    expect(await tryLockRssFeedItemForTest(holder, lowId!)).toBe(true)
    const writing = writeLanguageDetectionResults({
      table: 'rss_feed_items',
      rows: [highId!, lowId!].map(id => ({
        id,
        data,
        detectedLanguage: 'en',
        contentSha256: Buffer.alloc(32, 1),
        inputSha256: Buffer.alloc(32, 2),
        resultsJson: '{}',
      })),
    })
    await waitForBlockedTestWriters(holder, 'updateLanguageDetection:rss_feed_items', 1)

    // The blocked batch has not reached the higher id, so this batch can still take it.
    const highWasFree = await tryLockRssFeedItemForTest(holder, highId!)
    await holder.commit()

    expect(highWasFree).toBe(true)
    expect((await writing).toSorted()).toEqual([lowId, highId])
    const state = await getLanguageDetectionStateForTest('rss_feed_items', highId!)
    expect(state.lingua_rs_detected_language).toBe('en')
  })
})
