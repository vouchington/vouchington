import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@voucha/test-helpers'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { deleteLosingBookmark, moveBookmark } from './merge-bookmark-writes.mts'
import { topicMergeBookmarkPages } from './merge-reference-page-inventory.mts'

describe('topic merge bookmark writes', () => {
  it('deletes the loser and moves the survivor in the relation selected by each bookmark page', async () => {
    expect(topicMergeBookmarkPages.length).toBeGreaterThan(0)
    await using query = await beginTransaction()
    const subject = crypto.randomUUID()
    const object = crypto.randomUUID()
    const nextSubject = crypto.randomUUID()
    const nextObject = crypto.randomUUID()
    for (const { table } of topicMergeBookmarkPages) {
      const writes = await captureScopedTestQueries(async () => {
        await deleteLosingBookmark(query, table, [nextSubject, nextObject])
        await moveBookmark(query, table, [subject, object, nextSubject, nextObject])
      })
      expect(
        writes.map(({ text, values }) => [
          /(DELETE FROM|UPDATE)\s+(\w+)/i.exec(text)?.slice(1),
          values,
        ]),
      ).toEqual([
        [
          ['DELETE FROM', table],
          [nextSubject, nextObject],
        ],
        [
          ['UPDATE', table],
          [subject, object, nextSubject, nextObject],
        ],
      ])
    }
  })
})
