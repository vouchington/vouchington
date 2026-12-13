import { createTestTopic } from '@voucha/test-helpers'
import { createTestTopicAliasForCategoryMapping } from '@voucha/test-helpers/entities/topic-alias-category-mappings'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { describe, expect, it } from 'vitest'
import { readCategoryDataWithAliases } from '../category-data.mts'
import { runCategoryTransaction } from '../category-transaction.mts'

describe('readCategoryDataWithAliases', () => {
  it('re-reads the alias and topic committed by another writer after RSS category discovery', async () => {
    const category = `rss_${crypto.randomUUID()}`
    const alias = category.replace('_', '-')
    const topic = await createTestTopic({ name: `Winner ${category}` })
    let winnerId: string | undefined
    const restore = runBeforePostgresStatementForTest('insertMissingHashtagAliases', async () => {
      // The pool write commits independently while the category transaction is open.
      winnerId = await createTestTopicAliasForCategoryMapping({ alias, topicId: topic.id })
    })
    try {
      const rows = await runCategoryTransaction({}, query =>
        readCategoryDataWithAliases(
          [{ rss_feed_item_id: crypto.randomUUID(), category, hashtag_alias: alias }],
          query,
        ),
      )
      expect(winnerId).toBeTypeOf('string')
      expect(rows).toMatchObject([{ new_topic_alias_id: winnerId, new_topic_id: topic.id }])
    } finally {
      restore()
    }
  })
})
