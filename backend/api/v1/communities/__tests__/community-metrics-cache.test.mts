import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { fillValkeyCache } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  insertTestCommunityListItem,
  insertTestProxyFollowCommunity,
} from '@voucha/test-helpers/entities/community-list-items'
import {
  createTestTopic,
  createTestUser,
  createTestUserDirect,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
  insertTestTopic,
} from '@voucha/test-helpers'
import { bookmarkEntity, unbookmarkEntity } from '@services/bookmarks/upsert'
import { createRequest } from '@voucha/test-helpers/api/server'
import { mergeTopicsForTest } from '@voucha/test-helpers/merge-topics'
import { getTopicByAny } from '@services/topics/get'
import { banUserFromCommunity } from '@services/communities/bans/create'
import { addCommunityListItem } from '@services/communities/list-items/add'
import { removeCommunityListItem } from '@services/communities/list-items/remove'
import { joinCommunity } from '@services/communities/members/join'
import { leaveCommunity } from '@services/communities/members/leave'
import { removeMember } from '@services/communities/members/remove'
import { getCommunityMetrics } from '@services/communities/metrics'
import { getCommunityMetricsCached } from '@services/communities/metrics-cached'
import { unpublishPost } from '@services/communities/publications/unpublish'
import { updateCommunity } from '@services/communities/update'

async function createTopic(createdById: string) {
  const suffix = randomUUID().slice(0, 8)
  return insertTestTopic({ name: `Metrics ${suffix}`, slug: `metrics-${suffix}`, createdById })
}

/** An owned community with one member, seeded without services so nothing marks its entry evicted. */
async function seedCommunity() {
  const [owner, member] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({ createdById: owner.id })
  const ownerMembership = await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })
  const membership = await insertTestCommunityMember({
    communityId: community.id,
    userId: member.id,
  })
  return { owner, member, community, ownerMembership, membership }
}

async function seedPublishedPost(communityId: string, createdById: string) {
  const postId = await insertTestPost({
    title: `Metrics post ${randomUUID()}`,
    slug: `metrics-post-${randomUUID()}`,
    markdown: 'Counted by the community page.',
    createdById,
    communityId,
  })
  await insertTestCommunityPostReview({ communityId, postId })
  return postId
}

/** Fills the entry, and proves it: the next read issues no statement. */
async function primeCache(communityId: string) {
  await fillValkeyCache(caches.community_metrics, communityId, () =>
    getCommunityMetricsCached(communityId),
  )
  expect(await captureScopedTestQueries(() => getCommunityMetricsCached(communityId))).toEqual([])
  const metrics = await getCommunityMetricsCached(communityId)
  return metrics!
}

const read = async (communityId: string) => {
  const metrics = await getCommunityMetricsCached(communityId)
  return metrics!
}

describe('getCommunityMetricsCached', () => {
  it('returns each community the live metrics, and null for an unknown one', async () => {
    const { community } = await seedCommunity()
    const unknownId = randomUUID()
    const live = await getCommunityMetrics(community.id)

    expect(await Promise.all([community.id, unknownId].map(getCommunityMetricsCached))).toEqual([
      live,
      null,
    ])
    expect(await Promise.all([community.id, unknownId].map(getCommunityMetricsCached))).toEqual([
      live,
      null,
    ])
  })

  it('counts a joining member on the next read', async () => {
    const { community } = await seedCommunity()
    const joiner = await createTestUser()
    expect((await primeCache(community.id)).member_count).toBe(2)

    await joinCommunity(joiner.id, community)

    expect((await read(community.id)).member_count).toBe(3)
  })

  it('drops a leaving member on the next read', async () => {
    const { community, member, membership } = await seedCommunity()
    await primeCache(community.id)

    await leaveCommunity(member.id, { community: { ...community, owner: null }, membership })

    expect((await read(community.id)).member_count).toBe(1)
  })

  it('drops a removed member on the next read', async () => {
    const { community, owner, member } = await seedCommunity()
    await primeCache(community.id)

    await removeMember(owner.id, community, member.id)

    expect((await read(community.id)).member_count).toBe(1)
  })

  it('drops a banned member on the next read', async () => {
    const { community, owner, member } = await seedCommunity()
    await primeCache(community.id)

    await banUserFromCommunity(owner, community.id, member.id)

    expect((await read(community.id)).member_count).toBe(1)
  })

  it('counts an added list item on the next read', async () => {
    const { community, owner } = await seedCommunity()
    const topicId = await createTopic(owner.id)
    expect((await primeCache(community.id)).list_item_count).toBe(0)

    await addCommunityListItem(owner.id, community.id, 'topic', topicId)

    expect((await read(community.id)).list_item_count).toBe(1)
  })

  it('drops a removed list item on the next read', async () => {
    const { community, owner } = await seedCommunity()
    const item = await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'topic',
      entityId: await createTopic(owner.id),
      addedById: owner.id,
    })
    expect((await primeCache(community.id)).list_item_count).toBe(1)

    await removeCommunityListItem(owner.id, community.id, item.id, 'topic')

    expect((await read(community.id)).list_item_count).toBe(0)
  })

  it.each(['proxy_follow', 'proxy_mute'] as const)(
    'counts a new %s on the next read',
    async predicate => {
      const { community } = await seedCommunity()
      const subscriber = await createTestUserDirect()
      await primeCache(community.id)

      await bookmarkEntity(subscriber, 'community', community, predicate)

      expect(await read(community.id)).toMatchObject({
        [`${predicate}_count`]: 1,
        virtual_subscription_count: 1,
      })
    },
  )

  it('drops a withdrawn proxy follow on the next read', async () => {
    const { community } = await seedCommunity()
    const subscriber = await createTestUserDirect()
    await insertTestProxyFollowCommunity(subscriber.id, community.id)
    expect((await primeCache(community.id)).proxy_follow_count).toBe(1)

    await unbookmarkEntity(subscriber, 'community', community, 'proxy_follow')

    expect((await read(community.id)).proxy_follow_count).toBe(0)
  })

  it('drops an unpublished post on the next read', async () => {
    const { community, owner, member } = await seedCommunity()
    const postId = await seedPublishedPost(community.id, member.id)
    expect((await primeCache(community.id)).post_count).toBe(1)

    await unpublishPost(owner, community.id, postId)

    expect((await read(community.id)).post_count).toBe(0)
  })

  it('drops a deleted post on the next read', async () => {
    const { community, member } = await seedCommunity()
    const postId = await seedPublishedPost(community.id, member.id)
    expect((await primeCache(community.id)).post_count).toBe(1)

    const request = createRequest()
    await request.authenticateAs(member)
    await request.delete(`/api/v1/posts/${postId}`).expect(204)

    expect((await read(community.id)).post_count).toBe(0)
  })

  it('stops counting posts on the next read once the community is private', async () => {
    const { community, owner, member, ownerMembership } = await seedCommunity()
    await seedPublishedPost(community.id, member.id)
    expect((await primeCache(community.id)).post_count).toBe(1)

    await updateCommunity(owner, community.id, { visibility: 'private' }, ownerMembership)

    expect((await read(community.id)).post_count).toBe(0)
  })

  it('drops the duplicate list row of a topic merge on the next read', async () => {
    const { community, owner } = await seedCommunity()
    const admin = await createTestUser({ administrator: true })
    const [source, destination] = await Promise.all(
      [1, 2].map(async () => {
        const topic = await createTestTopic({ user: admin })
        return (await getTopicByAny(topic.id))!
      }),
    )
    for (const [order, topic] of [source!, destination!].entries())
      await insertTestCommunityListItem({
        communityId: community.id,
        itemType: 'topic',
        entityId: topic.id,
        addedById: owner.id,
        orderIndex: order,
      })
    expect((await primeCache(community.id)).list_item_count).toBe(2)

    await mergeTopicsForTest(admin, source!, destination!)

    expect((await read(community.id)).list_item_count).toBe(1)
  })
})
