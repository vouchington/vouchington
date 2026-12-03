import { randomInt } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestTopic,
  createTestUser,
  insertPostFeedShareForTest,
  insertScoredPostTopicCategoryRelation,
  setPostDeletedForTest,
} from '@voucha/test-helpers'
import { postsWorkConfig } from '@services/posts/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { encodeCursor } from '@modules/pagination'
import { getPostFeedIds } from '../get-ids.mts'

describe('topic share raw input continuation', () => {
  it('advances through raw shares of a deleted post before delivering an older share', async () => {
    await postsWorkConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
      feed_inspected_row_cap: 2,
    })
    try {
      const viewer = await createTestUser()
      const author = await createTestUser()
      const sharer = await createTestUser()
      const topic = await createTestTopic({ user: viewer })
      const valid = await createTestPost({ user: author })
      const deleted = await createTestPost({ user: author })
      for (const post of [valid, deleted])
        await insertScoredPostTopicCategoryRelation(post.id, topic.id, author.id)
      await setPostDeletedForTest(deleted.id)
      // Start in an owned 4-digit-year window below unrelated terminal-UUID posts in shared DB.
      const baseMs = Date.UTC(4000, 0, 1) + randomInt(0, 1_000_000_000) * 1_000
      for (const offset of [3, 2, 1])
        await insertPostFeedShareForTest({
          recipientUserId: viewer.id,
          sharedByUserId: sharer.id,
          postId: deleted.id,
          sortAt: new Date(baseMs + offset),
        })
      const visibleShare = await insertPostFeedShareForTest({
        recipientUserId: viewer.id,
        sharedByUserId: sharer.id,
        postId: valid.id,
        sortAt: new Date(baseMs),
      })
      const initialAfter = encodeCursor({
        timestamp: `${new Date(baseMs + 4).toISOString().slice(0, -1)}000Z`,
        id: 'ffffffff-ffff-7fff-bfff-ffffffffffff',
      })
      const options = {
        feed_type: 'follow_users' as const,
        hashtag_topic_ids: [topic.id],
        sort: 'new' as const,
        time_range: 'all' as const,
        limit: 5,
      }
      const first = await getPostFeedIds(viewer, { ...options, after: initialAfter })
      expect(first.results).toEqual([])
      expect(first.page_info.has_next_page).toBe(true)
      expect(first.page_info.end_cursor).toBeTruthy()
      expect(first.page_info.end_cursor).not.toBe(initialAfter)
      let after = first.page_info.end_cursor!
      let found = false
      for (let pageIndex = 0; pageIndex < 24; pageIndex += 1) {
        const page = await getPostFeedIds(viewer, { ...options, after })
        const ids = page.results.map(result => result.id)
        expect(ids.every(id => id === visibleShare)).toBe(true)
        if (ids.includes(visibleShare)) {
          found = true
          break
        }
        expect(page.page_info.has_next_page).toBe(true)
        expect(page.page_info.end_cursor).toBeTruthy()
        expect(page.page_info.end_cursor).not.toBe(after)
        after = page.page_info.end_cursor!
      }
      expect(found).toBe(true)
    } finally {
      restore()
    }
  })
})
