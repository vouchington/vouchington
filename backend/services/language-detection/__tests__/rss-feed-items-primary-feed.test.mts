import {
  addRssFeedItemSource,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  setRssFeedOwningTopicVoteScore,
} from '@voucha/test-helpers'
import { softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { softDeleteTestRssFeed } from '@voucha/test-helpers/entities/url-ranking'
import { getLanguageDetectionResultForTest } from '@voucha/test-helpers/sql-language-detection-state'
import { setRssFeedDeclaredLanguageForTest } from '@voucha/test-helpers/sql-rss-feeds'
import { describe, expect, it } from 'vitest'
import { detectRssFeedItemLanguageBatch } from '../batch-detect.mts'

describe('the declared language of an RSS item', () => {
  it('comes from the first-ranked feed, even if its topic is deleted', async () => {
    const [visible, hidden, user] = await Promise.all([
      itemInSpanishThenFrenchFeed(),
      itemInSpanishThenFrenchFeed(),
      createTestUser(),
    ])
    await softDeleteTopic(hidden.firstTopicId, user.id)

    await detectRssFeedItemLanguageBatch([visible.itemId, hidden.itemId])

    const results = await Promise.all(
      [visible.itemId, hidden.itemId].map(id =>
        getLanguageDetectionResultForTest('rss_feed_items', id),
      ),
    )
    const spanish = { source: 'declared', language: 'es' }
    expect(results.map(result => result.lingua_rs_results)).toEqual([spanish, spanish])
  })

  it('is replaced by the text of an item without a live feed', async () => {
    const topic = await createTestTopic()
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feedId, {
      title: 'Die Würde des Menschen ist unantastbar und ihr Schutz ist Verpflichtung aller',
    })
    await setRssFeedDeclaredLanguageForTest(feedId, 'es')
    await softDeleteTestRssFeed(feedId)

    await detectRssFeedItemLanguageBatch([item.id])

    const result = await getLanguageDetectionResultForTest('rss_feed_items', item.id)
    expect(result.lingua_rs_detected_language).toBe('de')
  })
})

/** An item in two feeds; the Spanish one outranks the French one on topic votes alone. */
async function itemInSpanishThenFrenchFeed() {
  const [firstTopic, secondTopic] = await Promise.all([createTestTopic(), createTestTopic()])
  const [first, second] = await Promise.all([
    createTestRssFeedWithTiming(firstTopic.id),
    createTestRssFeedWithTiming(secondTopic.id),
  ])
  const item = await createTestRssFeedItemWithUrl(second)
  await Promise.all([
    addRssFeedItemSource(first, item.id),
    setRssFeedOwningTopicVoteScore(first, 100, 0),
    setRssFeedOwningTopicVoteScore(second, 1, 0),
    setRssFeedDeclaredLanguageForTest(first, 'es'),
    setRssFeedDeclaredLanguageForTest(second, 'fr'),
  ])
  return { itemId: item.id, firstTopicId: firstTopic.id }
}
