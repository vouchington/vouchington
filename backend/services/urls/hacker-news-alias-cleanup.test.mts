import { randomUUID } from 'node:crypto'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { describe, expect, it, vi } from 'vitest'
import { removeSourceHackerNewsReferences } from './hacker-news-alias-cleanup.mts'
import * as limits from './hacker-news-reference-limits.mts'

describe('removeSourceHackerNewsReferences', () => {
  it('locks totals first and deletes stories then comments with their own per-URL bounds', async () => {
    const sourceIds = [randomUUID(), randomUUID()]
    using maxValue = vi.spyOn(limits, 'getHackerNewsReferenceMaxValue')
    const bounds = {
      ...limits.hackerNewsReferenceMaxValues,
      stories_per_url: 3,
      comments_per_url: 7,
    }
    maxValue.mockImplementation(field => bounds[field])
    const statements = await withPostgresTransactionForTest(query =>
      captureScopedTestQueries(() => removeSourceHackerNewsReferences(sourceIds, query)),
    )
    expect(statements).toHaveLength(3)
    expect(statements[0]?.text).toContain('DELETE FROM url_hacker_news_totals')
    expect(statements[0]?.values).toEqual([sourceIds])
    for (const [index, table, limit] of [
      [1, 'url_hacker_news_stories', 3],
      [2, 'url_hacker_news_comments', 7],
    ] as const) {
      const statement = statements[index]
      expect(statement?.text).toContain(`SELECT url_id, hacker_news_item_id FROM ${table}`)
      expect(statement?.text).toContain(`DELETE FROM ${table} AS removed`)
      expect(statement?.values).toEqual([sourceIds, limit])
    }
  })
})
