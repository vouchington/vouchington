import { invalidateTestTopics } from '@voucha/test-helpers/entities/topics/invalidate'
import { randomUUID } from 'node:crypto'
import {
  beginTransaction,
  createTestTopic,
  createTestTopicAliasForCategoryMapping,
} from '@voucha/test-helpers'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { describe, expect, it, onTestFinished } from 'vitest'
import { readCategoryDataWithAliases } from '../category-data.mts'

describe('readCategoryDataWithAliases', () => {
  it('returns the committed alias and topic when another transaction wins the insert', async () => {
    const alias = `race-${randomUUID()}`
    const category = `category-${randomUUID()}`
    const topic = await createTestTopic()
    const rssFeedItemId = randomUUID()
    let committedAliasId: string | undefined
    onTestFinished(
      beforePostgresTransactionQueryForTest(
        'insertMissingHashtagAliases',
        values => {
          const requested = values[0]
          return Array.isArray(requested) && requested.includes(alias)
        },
        async () => {
          await using winner = await beginTransaction()
          committedAliasId = await createTestTopicAliasForCategoryMapping(
            { alias, topicId: topic.id },
            { query: winner },
          )
          await winner.commit()
          await invalidateTestTopics(topic.id, alias)
        },
      ),
    )

    await using query = await beginTransaction()
    const rows = await readCategoryDataWithAliases(
      [{ rss_feed_item_id: rssFeedItemId, category, hashtag_alias: alias }],
      query,
    )

    expect(rows).toEqual([
      expect.objectContaining({
        rss_feed_item_id: rssFeedItemId,
        category_text: category,
        hashtag_alias: alias,
        new_topic_alias_id: committedAliasId,
        new_topic_id: topic.id,
      }),
    ])
  })
})
