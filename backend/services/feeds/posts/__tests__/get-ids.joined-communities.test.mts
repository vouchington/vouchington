import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestTopic,
  createTestUser,
  followUser,
  hardDeleteTestPosts,
  insertScoredPostTopicCategoryRelation,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
  removeTestCommunityMember,
  setPostVotesScoreUp,
  setTestPostVoteScores,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import type { PostFeedOptions } from '../../types.mts'
import { getPostFeedIds } from '../get-ids.mts'

type Visibility = 'public' | 'private'

async function createCommunity(owner: PrivateUser, visibility: Visibility = 'public') {
  return insertTestCommunity({ createdById: owner.id, visibility })
}

async function createCommunityPost(owner: PrivateUser, communityId: string) {
  const post = await createTestPost({ user: owner, community_id: communityId })
  await insertTestCommunityPostReview({ communityId, postId: post.id, submittedById: owner.id })
  return post
}

async function listEntityIds(viewer: PrivateUser, options: PostFeedOptions = {}) {
  const { results } = await getPostFeedIds(viewer, {
    feed_type: 'follow_communities',
    limit: 100,
    ...options,
  })
  return results.map(result => result.entity_id)
}

describe('getPostFeedIds (joined communities)', () => {
  let owner: PrivateUser

  beforeAll(async () => {
    owner = await createTestUser()
  })

  it('lists only posts in the communities the viewer has joined', async () => {
    const viewer = await createTestUser()
    const [joined, joinedPrivate, other] = await Promise.all([
      createCommunity(owner),
      createCommunity(owner, 'private'),
      createCommunity(owner),
    ])
    await Promise.all([
      insertTestCommunityMember({ communityId: joined.id, userId: viewer.id }),
      insertTestCommunityMember({ communityId: joinedPrivate.id, userId: viewer.id }),
      // A followed author's post outside the viewer's communities belongs to the People feed.
      followUser(viewer, owner),
    ])
    const joinedPost = await createCommunityPost(owner, joined.id)
    const privatePost = await createCommunityPost(owner, joinedPrivate.id)
    await createCommunityPost(owner, other.id)
    await createTestPost({ user: owner })

    expect(await listEntityIds(viewer)).toEqual([privatePost.id, joinedPost.id])
  })

  it('leaves out posts that the community has not approved', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
    const approved = await createCommunityPost(owner, community.id)
    const pending = await createTestPost({ user: owner, community_id: community.id })
    await insertTestPendingCommunityPostReview({ communityId: community.id, postId: pending.id })

    expect(await listEntityIds(viewer)).toEqual([approved.id])
  })

  it.each([{ sort: 'new' }, { sort: 'hot' }] as const)(
    'leaves out unapproved posts for an administrator by $sort',
    async options => {
      const administrator: PrivateUser = {
        ...(await createTestUser()),
        roles: ['administrator'],
      }
      const community = await createCommunity(owner)
      await insertTestCommunityMember({ communityId: community.id, userId: administrator.id })
      const approved = await createCommunityPost(owner, community.id)
      const pending = await createTestPost({ user: owner, community_id: community.id })
      await insertTestPendingCommunityPostReview({ communityId: community.id, postId: pending.id })
      try {
        // High enough to stay inside the inspected-row cap of a shared database.
        for (const post of [approved, pending]) await setPostVotesScoreUp(post.id, 1_000_000)

        expect(await listEntityIds(administrator, options)).toEqual([approved.id])
      } finally {
        await hardDeleteTestPosts([approved.id, pending.id])
      }
    },
  )

  it('stops listing a community after the viewer leaves it', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
    const post = await createCommunityPost(owner, community.id)
    expect(await listEntityIds(viewer)).toEqual([post.id])

    await removeTestCommunityMember(community.id, viewer.id)

    expect(await listEntityIds(viewer)).toEqual([])
  })

  it('hides a community while the viewer is banned from it', async () => {
    const viewer = await createTestUser()
    const [banned, expired] = await Promise.all([createCommunity(owner), createCommunity(owner)])
    await Promise.all(
      [banned, expired].map(community =>
        insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
      ),
    )
    await createCommunityPost(owner, banned.id)
    const visible = await createCommunityPost(owner, expired.id)
    await insertTestCommunityBan({
      communityId: banned.id,
      userId: viewer.id,
      bannedById: owner.id,
    })
    await insertTestCommunityBan({
      communityId: expired.id,
      userId: viewer.id,
      bannedById: owner.id,
      expiresAt: new Date(Date.now() - 60_000),
    })

    expect(await listEntityIds(viewer)).toEqual([visible.id])
  })

  it('pages newest first without repeating a post', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
    const older = await createCommunityPost(owner, community.id)
    const newer = await createCommunityPost(owner, community.id)
    const options = { feed_type: 'follow_communities', limit: 1 } as const

    const first = await getPostFeedIds(viewer, options)
    expect(first.results.map(result => result.entity_id)).toEqual([newer.id])
    expect(first.page_info.has_next_page).toBe(true)

    const second = await getPostFeedIds(viewer, {
      ...options,
      after: first.page_info.end_cursor ?? undefined,
    })
    expect(second.results.map(result => result.entity_id)).toEqual([older.id])
    expect(second.page_info.has_next_page).toBe(false)
  })

  it('narrows to a hashtag topic', async () => {
    const viewer = await createTestUser()
    const [community, topic] = await Promise.all([createCommunity(owner), createTestTopic()])
    await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
    const tagged = await createCommunityPost(owner, community.id)
    await createCommunityPost(owner, community.id)
    await insertScoredPostTopicCategoryRelation(tagged.id, topic.id, owner.id)

    expect(await listEntityIds(viewer, { hashtag_topic_ids: [topic.id] })).toEqual([tagged.id])
  })

  it('keeps joined community posts out of the People feed', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
      followUser(viewer, owner),
    ])
    const post = await createCommunityPost(owner, community.id)

    expect(await listEntityIds(viewer, { feed_type: 'follow_users' })).not.toContain(post.id)
  })
})

describe('getPostFeedIds (joined communities in Following)', () => {
  let owner: PrivateUser

  // A new author per test: the viewer follows them, so another test's posts would be listed too.
  beforeEach(async () => {
    owner = await createTestUser()
  })

  it.each([
    { sort: 'new', time_range: '1w' },
    { sort: 'hot', time_range: '1w' },
    { sort: 'hot', time_range: 'all' },
  ] as const)('mixes in joined communities only ($sort, $time_range)', async options => {
    const viewer = await createTestUser()
    const [joined, other] = await Promise.all([createCommunity(owner), createCommunity(owner)])
    await Promise.all([
      insertTestCommunityMember({ communityId: joined.id, userId: viewer.id }),
      followUser(viewer, owner),
    ])
    const [joinedPost, otherPost, followedPost] = [
      await createCommunityPost(owner, joined.id),
      await createCommunityPost(owner, other.id),
      await createTestPost({ user: owner }),
    ]
    for (const post of [joinedPost, otherPost, followedPost]) await setPostVotesScoreUp(post.id, 5)

    const listed = await listEntityIds(viewer, { feed_type: 'any', ...options })

    expect(listed.toSorted()).toEqual([joinedPost.id, followedPost.id].toSorted())
  })

  it('lists every joined community post in order, across pages', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: viewer.id }),
      followUser(viewer, owner),
    ])
    const posts = [
      await createTestPost({ user: owner }),
      await createCommunityPost(owner, community.id),
      await createCommunityPost(owner, community.id),
      await createCommunityPost(owner, community.id),
    ].map(post => post.id)
    const options = { feed_type: 'any', limit: 2 } as const

    const first = await getPostFeedIds(viewer, options)
    const second = await getPostFeedIds(viewer, {
      ...options,
      after: first.page_info.end_cursor ?? undefined,
    })

    expect([...first.results, ...second.results].map(result => result.entity_id)).toEqual(
      posts.toReversed(),
    )
    expect(second.page_info.has_next_page).toBe(false)
  })

  it.each([{ sort: 'new' }, { sort: 'hot' }] as const)(
    'leaves out unapproved community posts for an administrator by $sort',
    async options => {
      const administrator: PrivateUser = {
        ...(await createTestUser()),
        roles: ['administrator'],
      }
      const community = await createCommunity(owner)
      await insertTestCommunityMember({ communityId: community.id, userId: administrator.id })
      const approved = await createCommunityPost(owner, community.id)
      const pending = await createTestPost({ user: owner, community_id: community.id })
      await insertTestPendingCommunityPostReview({ communityId: community.id, postId: pending.id })
      try {
        for (const post of [approved, pending]) await setPostVotesScoreUp(post.id, 1_000_000)

        const listed = await listEntityIds(administrator, { feed_type: 'any', ...options })

        expect(listed).toEqual([approved.id])
      } finally {
        await hardDeleteTestPosts([approved.id, pending.id])
      }
    },
  )

  it('leaves out a joined community post below the minimum score', async () => {
    const viewer = await createTestUser()
    const community = await createCommunity(owner)
    await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
    const [kept, buried] = [
      await createCommunityPost(owner, community.id),
      await createCommunityPost(owner, community.id),
    ]
    await setTestPostVoteScores(kept.id, 0, 5)
    await setTestPostVoteScores(buried.id, 0, 6)

    expect(await listEntityIds(viewer, { feed_type: 'any' })).toEqual([kept.id])
  })
})
