import { captureEmptyPage } from '@voucha/test-helpers/query-routing'
import { describe, expect, it } from 'vitest'
import { processTopicMergeCleanupPage } from './merge-cleanup-page.mts'

describe('topic merge cleanup', () => {
  it.each([
    [0, 'topic_merge_parent_ancestors', 'topic_id'],
    [1, 'topic_merge_metric_users', 'user_id'],
    [2, 'topic_merge_operation_aliases', 'alias_id'],
  ] as const)('drains position %i in key order before advancing', async (position, table, key) => {
    const id = crypto.randomUUID()
    for (const count of [1, 0]) {
      const { query, calls } = captureEmptyPage(count)
      const result = await processTopicMergeCleanupPage(query, id, position, 5)
      expect(calls).toEqual([
        [
          expect.stringContaining(
            `SELECT ${key} FROM ${table} WHERE operation_id = $1::uuid
      ORDER BY ${key} LIMIT $2::integer
    ) DELETE FROM ${table} target USING page
      WHERE target.operation_id = $1::uuid AND target.${key} = page.${key}`,
          ),
          [id, 5],
        ],
      ])
      expect(result).toEqual({ position: count ? position : position + 1, hasMore: true })
    }
  })

  it('stops after the last scratch table without issuing a query', async () => {
    const { query, calls } = captureEmptyPage()
    const result = await processTopicMergeCleanupPage(query, crypto.randomUUID(), 3, 5)
    expect(result).toEqual({ position: 3, hasMore: false })
    expect(calls).toHaveLength(0)
  })
})
