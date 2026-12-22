import { beginTransaction, createTestTopic, withCapturedTestQueries } from '@voucha/test-helpers'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  readTopicTextCategoryRawPage,
  type TopicTextCategoryRelation,
} from './topic-text-category-raw-page.mts'

const sources = {
  rss_feed_item_categories: { table: 'rss_feed_items', key: 'rss_feed_item_id' },
  rss_feed_categories: { table: 'rss_feeds', key: 'rss_feed_id' },
} satisfies Record<TopicTextCategoryRelation, { table: string; key: string }>

const nil = '00000000-0000-0000-0000-000000000000'

describe('readTopicTextCategoryRawPage', () => {
  for (const relation of Object.keys(sources) as TopicTextCategoryRelation[]) {
    const { table, key } = sources[relation]
    it(`pages ${relation} by its content key within the frozen bound`, async () => {
      const topic = await createTestTopic()
      await using query = await beginTransaction()
      const { result, queries } = await withCapturedTestQueries(() =>
        readTopicTextCategoryRawPage(query, topic.id, relation, null, 3),
      )
      expect(queries).toHaveLength(3)
      expect(queries[0]!.text).toContain('FROM topics')
      expect(queries[0]!.values).toEqual([topic.id])
      expect(queries[1]!.text).toContain(
        `FROM ${table} WHERE id > $1::uuid ORDER BY id DESC LIMIT 1`,
      )
      expect(queries[1]!.values).toEqual([nil])
      const cursor = result.cursor!
      expect(cursor.phase).toBe(1)
      expect(queries[2]!.text).toContain(`JOIN ${relation} category`)
      expect(queries[2]!.text).toContain(`category.${key} AS content_id`)
      expect(queries[2]!.text).toContain(`category.${key} > $2::uuid`)
      expect(queries[2]!.text).toContain(`category.${key} <= $3::uuid`)
      expect(queries[2]!.text).toContain(`ORDER BY category.${key}`)
      expect(queries[2]!.values).toEqual([topic.name.toLowerCase(), nil, cursor.scanUpperId, 4])

      const afterId = randomUUID()
      const { queries: resumed } = await withCapturedTestQueries(() =>
        readTopicTextCategoryRawPage(query, topic.id, relation, { ...cursor, afterId }, 3),
      )
      expect(resumed).toHaveLength(1)
      expect(resumed[0]!.text).toBe(queries[2]!.text)
      expect(resumed[0]!.values).toEqual([topic.slug, afterId, cursor.scanUpperId, 4])
    })
  }
})
