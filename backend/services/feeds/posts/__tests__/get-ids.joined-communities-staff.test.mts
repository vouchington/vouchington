import { describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestUser,
  hardDeleteTestPosts,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  setPostVotesScoreUp,
  setTestPostClearanceStatus,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { getPostFeedIds } from '../get-ids.mts'

describe('getPostFeedIds (joined communities for an administrator)', () => {
  it.each([{ sort: 'new' }, { sort: 'hot' }] as const)(
    'lists only platform-cleared community posts in Following and Communities by $sort',
    async ({ sort }) => {
      const administrator: PrivateUser = {
        ...(await createTestUser()),
        roles: ['administrator'],
      }
      const author = await createTestUser()
      const community = await insertTestCommunity({ createdById: author.id, visibility: 'public' })
      await insertTestCommunityMember({ communityId: community.id, userId: administrator.id })
      const posts = []
      for (const user of [author, author, administrator]) {
        const post = await createTestPost({ user, community_id: community.id })
        await insertTestCommunityPostReview({
          communityId: community.id,
          postId: post.id,
          submittedById: user.id,
        })
        // High enough to stay inside the inspected-row cap of a shared database.
        await setPostVotesScoreUp(post.id, 1_000_000)
        posts.push(post.id)
      }
      const [cleared, uncleared, ownUncleared] = posts
      try {
        for (const postId of [uncleared!, ownUncleared!])
          await setTestPostClearanceStatus(postId, 'pending')

        for (const feed_type of ['any', 'follow_communities'] as const) {
          const { results } = await getPostFeedIds(administrator, { feed_type, sort, limit: 100 })
          const listed = results.map(result => result.entity_id)

          expect(listed.toSorted()).toEqual([cleared, ownUncleared].toSorted())
        }
      } finally {
        await hardDeleteTestPosts(posts)
      }
    },
  )
})
