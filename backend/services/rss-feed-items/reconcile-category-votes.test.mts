import { expectedCategoryVoteRead } from '@voucha/test-helpers/rss-category-vote-queries'
import { describe, expect, it } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { beginTransaction } from '@voucha/test-helpers'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { retractUnsupportedCategorizerVotes } from './reconcile-category-votes.mts'

describe('RSS categorizer vote reconciliation', () => {
  it('pairs each relation with its category column and corresponding item and object IDs', async () => {
    const first = uuidv7()
    const second = uuidv7()
    const topic = uuidv7()
    const alias = uuidv7()
    await using query = await beginTransaction()
    const statements = await captureScopedTestQueries(() =>
      retractUnsupportedCategorizerVotes(
        [
          { rss_feed_item_id: first, topic_id: topic, topic_alias_id: null },
          { rss_feed_item_id: second, topic_id: null, topic_alias_id: alias },
        ],
        query,
      ),
    )
    expect(statements.filter(({ text }) => text.includes('unsupportedRelations'))).toMatchObject([
      expectedCategoryVoteRead(
        'relation__rss_feed_item__category__topic',
        'topic_id',
        first,
        topic,
      ),
      expectedCategoryVoteRead(
        'relation__rss_feed_item__category__topic_alias',
        'topic_alias_id',
        second,
        alias,
      ),
    ])
  })
})
