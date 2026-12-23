import { describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestUser,
  hardDeleteTestPosts,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
  setPostVotesScoreUp,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { postsWorkConfig } from '@services/posts/work-limits'
import { getPostFeedIds } from '../get-ids.mts'

// High enough to stay inside the inspected-row cap of a shared database.
const TOP_SCORE = 1_000_000

describe('getPostFeedIds (joined communities, ranked)', () => {
  it.each([
    { sort: 'new', time_range: 'all' },
    { sort: 'hot', time_range: '1w' },
    { sort: 'hot', time_range: 'all' },
  ] as const)(
    'ends the $sort/$time_range feed at once for a viewer who has joined no communities',
    async options => {
      await postsWorkConfig.waitForInitialization()
      const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
        feed_inspected_row_cap: 1,
      })
      try {
        const [viewer, author] = await Promise.all([createTestUser(), createTestUser()])
        const posts = [
          await createTestPost({ user: author }),
          await createTestPost({ user: author }),
        ]
        for (const post of posts) await setPostVotesScoreUp(post.id, 5)

        const page = await getPostFeedIds(viewer, { feed_type: 'follow_communities', ...options })

        expect(page.results).toEqual([])
        expect(page.page_info.has_next_page).toBe(false)
      } finally {
        restore()
      }
    },
  )

  it.each([
    { sort: 'hot', time_range: '1w' },
    { sort: 'hot', time_range: 'all' },
  ] as const)(
    'lists only approved posts from joined communities by $sort/$time_range',
    async options => {
      const [viewer, owner] = await Promise.all([createTestUser(), createTestUser()])
      const [joined, banned, other] = await Promise.all([
        insertTestCommunity({ createdById: owner.id }),
        insertTestCommunity({ createdById: owner.id }),
        insertTestCommunity({ createdById: owner.id }),
      ])
      await Promise.all(
        [joined, banned].map(community =>
          insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
        ),
      )
      await insertTestCommunityBan({
        communityId: banned.id,
        userId: viewer.id,
        bannedById: owner.id,
      })
      const createIn = async (communityId: string, score: number) => {
        const post = await createTestPost({ user: owner, community_id: communityId })
        await setPostVotesScoreUp(post.id, score)
        return post.id
      }
      const lower = await createIn(joined.id, TOP_SCORE)
      const higher = await createIn(joined.id, TOP_SCORE * 10)
      const pending = await createIn(joined.id, TOP_SCORE)
      const fromBanned = await createIn(banned.id, TOP_SCORE)
      const fromOther = await createIn(other.id, TOP_SCORE)
      try {
        for (const [communityId, postId] of [
          [joined.id, lower],
          [joined.id, higher],
          [banned.id, fromBanned],
          [other.id, fromOther],
        ] as const)
          await insertTestCommunityPostReview({ communityId, postId, submittedById: owner.id })
        await insertTestPendingCommunityPostReview({ communityId: joined.id, postId: pending })

        const page = await getPostFeedIds(viewer, { feed_type: 'follow_communities', ...options })

        expect(page.results.map(result => result.entity_id)).toEqual([higher, lower])
      } finally {
        await hardDeleteTestPosts([lower, higher, pending, fromBanned, fromOther])
      }
    },
  )
})
