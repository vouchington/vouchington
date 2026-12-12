import { softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { beginTransaction, createTestTopic, createTestUser } from '@voucha/test-helpers'
import {
  insertEntityRelation,
  softDeleteEntityRelationTest,
} from '@voucha/test-helpers/entities/entity-relations'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { paginationConfig } from '@services/pagination'
import { describe, expect, it } from 'vitest'
import { getTopicChildrenPage, getTopicParentsPage } from './hierarchy.mts'

const relation = 'relation__topic__parent__topic'

describe('topic hierarchy', () => {
  it.each(['parents', 'children'] as const)(
    'pages live %s by ID with a capped limit and full total',
    async direction => {
      const user = await createTestUser()
      const topic = await createTestTopic({ user })
      const ids = (await Promise.all(Array.from({ length: 4 }, () => createTestTopic({ user }))))
        .map(t => t.id)
        .toSorted()
      const endpoints = (id: string): [string, string] =>
        direction === 'parents' ? [topic.id, id] : [id, topic.id]
      for (const id of ids.toReversed()) await insertEntityRelation(relation, ...endpoints(id))
      await softDeleteEntityRelationTest(relation, ...endpoints(ids[1]!))
      await softDeleteTopic(ids[0]!, user.id)
      const page = direction === 'parents' ? getTopicParentsPage : getTopicChildrenPage
      const restore = overrideDynamicConfigFieldsForTest(paginationConfig, { max_limit: 1 })
      try {
        const first = await page(topic.id, { limit: 100 })
        expect(first.results.map(t => t.id)).toEqual([ids[2]])
        expect(first.total_count).toBe(2)
        expect(first.page_info.has_next_page).toBe(true)
        await using query = await beginTransaction()
        const last = await page(topic.id, { after: first.page_info.end_cursor! }, { query })
        expect(last.results.map(t => t.id)).toEqual([ids[3]])
        expect(last.total_count).toBe(2)
        expect(last.page_info).toMatchObject({ has_next_page: false, end_cursor: null })
      } finally {
        restore()
      }
    },
  )
})
