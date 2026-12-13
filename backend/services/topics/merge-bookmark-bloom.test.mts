import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestTopic, createTestUser } from '@voucha/test-helpers'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  processTopicMergeBookmarkBloomPage,
  topicMergeBookmarkRelationTables,
} from './merge-effects-bookmarks.mts'
import { registerBookmarkBloomFixture } from '@voucha/test-helpers/bookmark-bloom-fixture'
import {
  getTopicMergeBookmarks,
  seedTopicMergeReadyBookmarkBloom,
} from '@voucha/test-helpers/topic-merge-bookmark-bloom'
import { getTopicByAny } from './get.mts'
import { mergeTopicsForTest as mergeTopicAliases } from '@voucha/test-helpers/merge-topics'

describe('topic merge bookmark bloom maintenance', () => {
  const fixture = registerBookmarkBloomFixture()

  it('reads the corresponding bookmark relation at every topic merge page position', async () => {
    expect(topicMergeBookmarkRelationTables.length).toBeGreaterThan(0)
    const destination = await createTestTopic({ user: fixture.user })
    await using query = await beginTransaction()
    for (const [position, table] of topicMergeBookmarkRelationTables.entries()) {
      const queries = await captureScopedTestQueries(() =>
        processTopicMergeBookmarkBloomPage(query, destination.id, position, null, 1),
      )
      expect(queries.map(({ text }) => /\bFROM\s+(\w+)/i.exec(text)?.[1])).toEqual([table])
    }
  })

  it('keeps destination follows visible through an already-ready owner bloom filter', async () => {
    const admin = await createTestUser({ administrator: true })
    const sourceRow = await createTestTopic({ user: admin })
    const destinationRow = await createTestTopic({ user: admin })
    const source = await getTopicByAny(sourceRow.id)
    const destination = await getTopicByAny(destinationRow.id)
    if (!source || !destination) throw new Error('Test topics not found')
    await seedTopicMergeReadyBookmarkBloom(fixture.user, source.id)
    const before = await getTopicMergeBookmarks(fixture.user, [source.id, destination.id])
    expect(before[source.id]?.follow).toBe(true)
    expect(before[destination.id]?.follow).not.toBe(true)
    await mergeTopicAliases(admin, source, destination)
    const after = await getTopicMergeBookmarks(fixture.user, [destination.id])
    expect(after[destination.id]?.follow).toBe(true)
  })
})
