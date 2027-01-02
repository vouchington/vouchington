import { it, expect, describe } from 'vitest'
import { getPostFeedIds } from '../get-ids.mts'
import {
  followUser,
  followTopic,
  insertTestCommunityBan,
  createTestUser,
  createTestPost,
  createTestTopic,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestProxyFollowCommunity,
  insertTestProxyMuteCommunity,
  insertScoredPostTopicCategoryRelation,
} from '@voucha/test-helpers'
import {
  processFollowerDistributionChunk,
  sharePostWithFollowers,
} from '@services/follower-distributions'

describe('getPostFeedIds', () => {
  it('places shared posts ahead of older direct rows using share time', async () => {
    const viewer = await createTestUser()
    const followedUser = await createTestUser()
    const creator = await createTestUser()

    await followUser(viewer, followedUser)

    const olderDirectPost = await createTestPost({ user: followedUser, title: 'Direct post' })
    const sharedPost = await createTestPost({ user: creator, title: 'Shared post' })

    await processFollowerDistributionChunk(
      (await sharePostWithFollowers(followedUser, sharedPost.id)).distribution_id,
    )

    const results: Awaited<ReturnType<typeof getPostFeedIds>>['results'] = []
    let after: string | undefined
    for (let index = 0; index < 30; index++) {
      const page = await getPostFeedIds(viewer, { feed_type: 'follow_users', limit: 10, after })
      results.push(...page.results)
      if (
        results.some(row => row.entity_id === olderDirectPost.id) ||
        !page.page_info.has_next_page
      )
        break
      const next = page.page_info.end_cursor ?? undefined
      if (!next || next === after) throw new Error('Expected advancing feed cursor')
      after = next
    }
    expect(results.map(row => row.entity_id)).toEqual([sharedPost.id, olderDirectPost.id])
    expect(results[0]?.delivery_type).toBe('share')
    expect(new Set(results.map(row => row.id)).size).toBe(results.length)
  })

  it('stops community topic follows after a public ban but keeps direct follows', async () => {
    const user = await createTestUser()
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const topic = await createTestTopic()
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'topic',
      entityId: topic.id,
    })
    await insertTestProxyFollowCommunity(user.id, community.id)

    const post = await createTestPost({ user: owner })
    await insertScoredPostTopicCategoryRelation(post!.id, topic.id, owner.id)

    const result = await getPostFeedIds(user, { feed_type: 'follow_topics', limit: 100 })

    expect(result.results.map(row => row.entity_id)).toContain(post.id)

    const directTopic = await createTestTopic()
    await followTopic(user, directTopic)
    const direct = await createTestPost({ user: owner })
    await insertScoredPostTopicCategoryRelation(direct.id, directTopic.id, owner.id)
    await insertTestCommunityBan({
      communityId: community.id,
      userId: user.id,
      bannedById: owner.id,
    })
    const banned = await getPostFeedIds(user, { feed_type: 'follow_topics', limit: 100 })
    expect(banned.results.map(row => row.entity_id)).toEqual([direct.id])
  })

  it('scopes posts to topics in the selected community list', async () => {
    const user = await createTestUser()
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const communityTopic = await createTestTopic()
    const unrelatedTopic = await createTestTopic()
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'topic',
      entityId: communityTopic.id,
    })

    const communityPost = await createTestPost({ user: owner })
    const unrelatedPost = await createTestPost({ user: owner })
    await insertScoredPostTopicCategoryRelation(communityPost!.id, communityTopic.id, owner.id)
    await insertScoredPostTopicCategoryRelation(unrelatedPost!.id, unrelatedTopic.id, owner.id)

    const result = await getPostFeedIds(user, {
      community_id: community.id,
      feed_type: 'follow_topics',
      limit: 100,
    })

    expect(result.results.some(r => r.entity_id === communityPost!.id)).toBe(true)
    expect(result.results.some(r => r.entity_id === unrelatedPost!.id)).toBe(false)
  })

  it('excludes posts tagged with topics from a proxy_mute community list', async () => {
    const user = await createTestUser()
    const owner = await createTestUser()
    await followUser(user, owner)

    const community = await insertTestCommunity({ createdById: owner.id })
    const topic = await createTestTopic()
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'topic',
      entityId: topic.id,
    })

    const post = await createTestPost({ user: owner })
    await insertScoredPostTopicCategoryRelation(post!.id, topic.id, owner.id)

    const followedPosts = async () =>
      (await getPostFeedIds(user, { feed_type: 'follow_users', limit: 100 })).results.map(
        row => row.entity_id,
      )
    expect(await followedPosts()).toContain(post.id)
    await insertTestProxyMuteCommunity(user.id, community.id)
    expect(await followedPosts()).not.toContain(post.id)
    await insertTestCommunityBan({
      communityId: community.id,
      userId: user.id,
      bannedById: owner.id,
    })
    expect(await followedPosts()).not.toContain(post.id)
  })
})
