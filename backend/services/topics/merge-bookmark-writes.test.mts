import {
  seedMergeBookmarks,
  type BookmarkEndpoints,
} from '@voucha/test-helpers/topic-merge-bookmark-writes'
import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  createTestPost,
  createTestTopic,
  insertTestCommunity,
} from '@voucha/test-helpers'
import { deleteLosingBookmark, moveBookmark } from './merge-bookmark-writes.mts'
import { topicMergeBookmarkPages } from './merge-reference-page-inventory.mts'

describe('topic merge bookmark writes', () => {
  it('deletes only the loser and moves only the source in every bookmark relation', async () => {
    const user = await createTestUser()
    const otherUser = await createTestUser()
    const communities = [
      await insertTestCommunity({ createdById: user.id }),
      await insertTestCommunity({ createdById: otherUser.id }),
    ] as const
    const posts = [
      await createTestPost({ user }),
      await createTestPost({ user: otherUser }),
    ] as const
    const parents = [await createTestTopic({ user }), await createTestTopic({ user })] as const
    const users = [user, otherUser] as const
    const source = await createTestTopic({ user })
    const destination = await createTestTopic({ user })
    const untouched = await createTestTopic({ user })
    expect(topicMergeBookmarkPages).toHaveLength(10)
    await using query = await beginTransaction()
    for (const { table } of topicMergeBookmarkPages) {
      const [fixed, other] = table.startsWith('relation__community__')
        ? communities
        : table.startsWith('relation__user__')
          ? users
          : table === 'relation__topic__parent__topic'
            ? parents
            : posts
      const endpoints = (topic: string, owner = fixed.id): BookmarkEndpoints =>
        table === 'relation__topic__mentioned__post' ? [topic, owner] : [owner, topic]
      const from = endpoints(source.id)
      const to = endpoints(destination.id)
      const controls = [
        endpoints(untouched.id),
        endpoints(source.id, other.id),
        endpoints(destination.id, other.id),
      ]
      const readRows = await seedMergeBookmarks(query, table, [from, to, ...controls])
      await deleteLosingBookmark(query, table, to)
      expect(new Set(await readRows())).toEqual(new Set([from, ...controls]))
      await moveBookmark(query, table, [...from, ...to])
      expect(new Set(await readRows())).toEqual(new Set([to, ...controls]))
    }
  })
})
