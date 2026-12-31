import { describe, expect, it } from 'vitest'
import {
  createTestPost as insertRawTestPost,
  createTestTopic,
  createTestUser,
  followTopic,
  followUser,
  insertTestCommunity,
} from '@voucha/test-helpers'
import { createTestPost } from '@voucha/test-helpers/services/posts/test-support'
import { caches } from '@services/entity-cache/caches'
import { invalidate } from '@services/entity-cache/invalidate'
import { bookmarkEntity } from '@services/bookmarks/upsert'
import { upsertEntityRelation } from '@services/entity-relations/upsert'
import { softDeleteEntityRelation } from '@services/entity-relations/delete'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import type {
  EntityRelationEntityType,
  EntityRelationPredicateType,
} from '@services/entity-relations/config'
import { deletePost } from '@services/posts/delete'
import { updatePost } from '@services/posts/update'
import { joinCommunity } from '@services/communities/members/join'
import { suspendUser } from '@services/users/suspension'
import {
  deleteUserAndDrainForTest,
  deleteUserForTest,
} from '@voucha/test-helpers/services/users/delete-test-support'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { upsertRecentlyViewed } from '@services/recently-viewed/store'
import type { PrivateUser } from '@services/users/types'
import { getOwnerProfileMetricsCached } from '../metrics-owner-cache.mts'

async function ownerMetrics(owner: PrivateUser) {
  const metrics = await getOwnerProfileMetricsCached(owner)
  if (!metrics?.private_count) throw new Error('Owner metrics must include private counts')
  return { count: metrics.count, private_count: metrics.private_count }
}

// One cold owner read already issues parallel queries. Finish each user's
// cache writes before starting the next read or exercising the relation writer.
async function primeOwnerPair(owner: PrivateUser, other: PrivateUser) {
  const first = await settleCacheFills(() => ownerMetrics(owner))
  const second = await settleCacheFills(() => ownerMetrics(other))
  return [first, second] as const
}

// The relation writers directly: bookmarkEntity also enqueues a metrics refresh job whose worker
// evicts the entry too, which would let these tests pass without the writer's own eviction.
const userRelation = (
  objectType: EntityRelationEntityType,
  predicate: EntityRelationPredicateType,
) => getEntityRelationMetadataOrThrow({ subjectType: 'user', objectType, predicate })

// Every eviction leaves a 60-second marker during which fills are not stored, so setup that must
// precede a cached read inserts rows directly instead of going through an evicting writer.
const isCached = async (userId: string) => (await caches.user_metrics_owner.get(userId)) !== null

describe('owner profile metrics cache', () => {
  it('serves the cached view until a writer evicts it', async () => {
    const owner = await createTestUser()
    expect((await settleCacheFills(() => ownerMetrics(owner))).count.discussions).toBe(0)
    expect(await isCached(owner.id)).toBe(true)

    // A raw insert bypasses every writer, so the cached count stays until eviction.
    await insertRawTestPost({ user: owner, post_type: 'discussion' })
    expect((await ownerMetrics(owner)).count.discussions).toBe(0)

    await invalidate.profile_metrics_by_id(owner.id)
    expect((await ownerMetrics(owner)).count.discussions).toBe(1)
  })

  it('refuses admins, who read their metrics live', async () => {
    const admin = await createTestUser({ administrator: true })
    await expect(getOwnerProfileMetricsCached(admin)).rejects.toThrow(
      'Admins read their profile metrics live',
    )
  })

  describe('posts', () => {
    it('counts a post the owner creates on the next read', async () => {
      const owner = await createTestUser()
      expect((await ownerMetrics(owner)).count.discussions).toBe(0)

      await createTestPost({ user: owner, post_type: 'discussion' })

      expect((await ownerMetrics(owner)).count.discussions).toBe(1)
    })

    it('drops a post the owner deletes on the next read', async () => {
      const owner = await createTestUser()
      const post = await insertRawTestPost({ user: owner, post_type: 'discussion' })
      expect((await ownerMetrics(owner)).count.discussions).toBe(1)

      await deletePost(owner, post)

      expect((await ownerMetrics(owner)).count.discussions).toBe(0)
    })

    it('evicts the entry when the owner anonymizes a post', async () => {
      const owner = await createTestUser()
      // Raw inserts start no publication jobs, whose metrics refresh would also evict the entry.
      const post = await insertRawTestPost({ user: owner, post_type: 'discussion' })
      expect((await ownerMetrics(owner)).count.discussions).toBe(1)
      await updatePost(owner, post, { is_anonymous: true })

      expect((await ownerMetrics(owner)).count.discussions).toBe(0)
    })
  })

  describe('relations', () => {
    it.each(['save', 'hide'] as const)('keeps shared counts on a post %s', async predicate => {
      const owner = await createTestUser()
      const post = await insertRawTestPost()
      await settleCacheFills(() => ownerMetrics(owner))
      expect(await isCached(owner.id)).toBe(true)
      await upsertEntityRelation(owner, userRelation('post', predicate), owner, [post])
      expect(await isCached(owner.id)).toBe(false)
      expect(await caches.user_metrics.get(owner.id)).not.toBeNull()
    })

    it.each(['mute', 'block'] as const)(
      'keeps both shared entries on a user %s',
      async predicate => {
        const owner = await createTestUser()
        const target = await createTestUser()
        await primeOwnerPair(owner, target)
        for (const user of [owner, target]) expect(await isCached(user.id)).toBe(true)
        await upsertEntityRelation(owner, userRelation('user', predicate), owner, [target])
        for (const user of [owner, target]) {
          expect(await isCached(user.id)).toBe(false)
          expect(await caches.user_metrics.get(user.id)).not.toBeNull()
        }
      },
    )

    it('counts a follow for both users on the next read', async () => {
      const [owner, followee] = await Promise.all([createTestUser(), createTestUser()])
      await primeOwnerPair(owner, followee)

      for (const user of [owner, followee])
        expect(await caches.user_metrics.get(user.id)).not.toBeNull()
      await upsertEntityRelation(owner, userRelation('user', 'follow'), owner, [followee])
      for (const user of [owner, followee])
        expect(await caches.user_metrics.get(user.id)).toBeNull()

      expect((await ownerMetrics(owner)).count.users_following).toBe(1)
      expect((await ownerMetrics(followee)).count.users_followers).toBe(1)
    })

    it('drops an unfollow for both users on the next read', async () => {
      const [owner, followee] = await Promise.all([createTestUser(), createTestUser()])
      await followUser(owner, followee)
      const [following, followed] = await primeOwnerPair(owner, followee)
      expect(following.count.users_following).toBe(1)
      expect(followed.count.users_followers).toBe(1)

      for (const user of [owner, followee])
        expect(await caches.user_metrics.get(user.id)).not.toBeNull()
      await softDeleteEntityRelation(owner, userRelation('user', 'follow'), owner, [followee])
      for (const user of [owner, followee])
        expect(await caches.user_metrics.get(user.id)).toBeNull()

      expect((await ownerMetrics(owner)).count.users_following).toBe(0)
      expect((await ownerMetrics(followee)).count.users_followers).toBe(0)
    })

    it('counts a topic follow on the next read', async () => {
      const owner = await createTestUser()
      await ownerMetrics(owner)

      await upsertEntityRelation(owner, userRelation('topic', 'follow'), owner, [
        await createTestTopic(),
      ])

      expect((await ownerMetrics(owner)).count.topics_following).toBe(1)
    })

    it('counts saves and hides on the next read', async () => {
      const owner = await createTestUser()
      const [saved, hidden] = await Promise.all([insertRawTestPost(), insertRawTestPost()])
      await ownerMetrics(owner)

      await bookmarkEntity(owner, 'post', saved, 'save')
      await bookmarkEntity(owner, 'post', hidden, 'hide')

      const { private_count } = await ownerMetrics(owner)
      expect(private_count.posts_saved).toBe(1)
      expect(private_count.posts_hidden).toBe(1)
    })

    it('counts a block for the blocker and evicts the blocked user', async () => {
      const [owner, blocked] = await Promise.all([createTestUser(), createTestUser()])
      await primeOwnerPair(owner, blocked)
      expect(await isCached(blocked.id)).toBe(true)

      await upsertEntityRelation(owner, userRelation('user', 'block'), owner, [blocked])

      expect(await isCached(blocked.id)).toBe(false)
      expect((await ownerMetrics(owner)).private_count.users_blocked).toBe(1)
    })
  })

  it('reads recently viewed counts live, without eviction', async () => {
    const owner = await createTestUser()
    await settleCacheFills(() => ownerMetrics(owner))

    await upsertRecentlyViewed('topic', (await createTestTopic()).id, null, owner.id)

    expect(await isCached(owner.id)).toBe(true)
    expect((await ownerMetrics(owner)).private_count.topics_viewed).toBe(1)
  })

  it('counts a community the owner joins on the next read', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: (await createTestUser()).id })
    await ownerMetrics(owner)

    await joinCommunity(owner.id, community)

    expect((await ownerMetrics(owner)).count.communities_member).toBe(1)
  })

  it("drops a suspended owner's posts on the next read", async () => {
    const [owner, admin] = await Promise.all([
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    await insertRawTestPost({ user: owner, post_type: 'discussion' })
    expect((await ownerMetrics(owner)).count.discussions).toBe(1)

    await suspendUser(admin, owner.id, 'allow')

    expect((await ownerMetrics(owner)).count.discussions).toBe(0)
  })

  it("drops a deleted follower from the owner's followers on the next read", async () => {
    const [owner, follower] = await Promise.all([createTestUser(), createTestUser()])
    await followUser(follower, owner)
    expect((await ownerMetrics(owner)).count.users_followers).toBe(1)

    await deleteUserAndDrainForTest(follower, follower)

    expect((await ownerMetrics(owner)).count.users_followers).toBe(0)
  })

  it('counts one topic after a merge of two topics the owner follows', async () => {
    const [owner, admin] = await Promise.all([
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    const [source, destination] = await Promise.all([createTestTopic(), createTestTopic()])
    await Promise.all([followTopic(owner, source), followTopic(owner, destination)])
    expect((await ownerMetrics(owner)).count.topics_following).toBe(2)

    await mergeTopicIdsForTest(admin, source.id, destination.id)

    expect((await ownerMetrics(owner)).count.topics_following).toBe(1)
  })

  it('evicts the entry when the owner deletes their account', async () => {
    const owner = await createTestUser()
    await ownerMetrics(owner)

    await deleteUserForTest(owner, owner)

    expect(await isCached(owner.id)).toBe(false)
  })
})
