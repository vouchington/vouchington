import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { postsWorkConfig } from '@services/posts/work-limits'
import type { PrivateUser } from '@services/users/types'
import { getPostFeedIds } from '../get-ids.mts'

async function createCommunity(owner: PrivateUser) {
  return insertTestCommunity({ createdById: owner.id, visibility: 'public' })
}

async function createCommunityPost(owner: PrivateUser, communityId: string, post_type?: 'article') {
  const post = await createTestPost({ user: owner, community_id: communityId, post_type })
  await insertTestCommunityPostReview({ communityId, postId: post.id, submittedById: owner.id })
  return post
}

describe('getPostFeedIds (joined community walk)', () => {
  let owner: PrivateUser

  beforeAll(async () => {
    owner = await createTestUser()
    await postsWorkConfig.waitForInitialization()
  })

  it('keeps busy and quiet communities in order when a page stops early', async () => {
    const viewer = await createTestUser()
    const [busy, quiet] = await Promise.all([createCommunity(owner), createCommunity(owner)])
    await Promise.all(
      [busy, quiet].map(community =>
        insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
      ),
    )
    const created: string[] = []
    for (const community of [quiet, busy, busy, quiet, busy, busy, busy, busy])
      created.push((await createCommunityPost(owner, community.id)).id)

    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
      feed_inspected_row_cap: 3,
    })
    try {
      const seen: string[] = []
      let after: string | undefined
      for (let page = 0; page <= created.length; page += 1) {
        const { results, page_info } = await getPostFeedIds(viewer, {
          feed_type: 'follow_communities',
          time_range: 'all',
          limit: 1,
          after,
        })
        seen.push(...results.map(result => result.entity_id))
        if (!page_info.has_next_page) break
        after = page_info.end_cursor ?? undefined
      }

      expect(seen).toEqual(created.toReversed())
    } finally {
      restore()
    }
  })

  it('gives a busy community the rows that quiet communities leave', async () => {
    const viewer = await createTestUser()
    const communities = await Promise.all(Array.from({ length: 5 }, () => createCommunity(owner)))
    await Promise.all(
      communities.map(community =>
        insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
      ),
    )
    const busy = communities[0]!
    const article = await createCommunityPost(owner, busy.id, 'article')
    for (const community of communities.slice(1)) await createCommunityPost(owner, community.id)
    for (let index = 0; index < 7; index += 1) await createCommunityPost(owner, busy.id)

    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
      feed_inspected_row_cap: 20,
    })
    try {
      const { results, page_info } = await getPostFeedIds(viewer, {
        feed_type: 'follow_communities',
        time_range: 'all',
        post_types: ['article'],
        limit: 1,
      })

      expect(results.map(result => result.entity_id)).toEqual([article.id])
      expect(page_info.has_next_page).toBe(false)
    } finally {
      restore()
    }
  })

  it('leaves a slower community enough rows when another one posts in a burst', async () => {
    const viewer = await createTestUser()
    const [burst, slow] = await Promise.all([createCommunity(owner), createCommunity(owner)])
    await Promise.all(
      [burst, slow].map(community =>
        insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
      ),
    )
    const slowPosts: string[] = []
    for (let daysAgo = 1; daysAgo <= 6; daysAgo += 1) {
      const postId = await insertTestPost({
        title: 'Slow community post',
        slug: randomUUID(),
        markdown: 'Slow community post',
        postType: daysAgo === 6 ? 'article' : 'discussion',
        createdById: owner.id,
        communityId: slow.id,
        createdAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
      })
      await insertTestCommunityPostReview({
        communityId: slow.id,
        postId,
        submittedById: owner.id,
      })
      slowPosts.push(postId)
    }
    for (let index = 0; index < 3; index += 1) await createCommunityPost(owner, burst.id)

    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
      feed_inspected_row_cap: 20,
    })
    try {
      const { results, page_info } = await getPostFeedIds(viewer, {
        feed_type: 'follow_communities',
        time_range: 'all',
        post_types: ['article'],
        limit: 1,
      })

      expect(results.map(result => result.entity_id)).toEqual([slowPosts.at(-1)])
      expect(page_info.has_next_page).toBe(false)
    } finally {
      restore()
    }
  })

  it('does not let comments use up the inspected rows', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
    const post = await createCommunityPost(owner, community.id)
    const comments: string[] = []
    for (let index = 0; index < 4; index += 1)
      comments.push(
        (
          await createTestPost({
            user: owner,
            community_id: community.id,
            post_type: 'comment',
            parent_post_id: post.id,
          })
        ).id,
      )

    const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
      feed_inspected_row_cap: 2,
    })
    try {
      const options = { feed_type: 'follow_communities', limit: 1 } as const
      const page = await getPostFeedIds(viewer, options)
      const commentPage = await getPostFeedIds(viewer, { ...options, post_types: ['comment'] })

      expect(page.results.map(result => result.entity_id)).toEqual([post.id])
      expect(page.page_info.has_next_page).toBe(false)
      expect(commentPage.results.map(result => result.entity_id)).toEqual([comments.at(-1)])
    } finally {
      restore()
    }
  })
})
