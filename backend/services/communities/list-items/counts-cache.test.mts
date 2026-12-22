import { ValkeyCache } from '@data-stores/valkey/cache'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import { describe, expect, it, vi } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestTopic,
} from '@voucha/test-helpers'
import { caches } from '@services/entity-cache/caches'
import { getCommunityByAnyCachedBatch } from '../get-cached.mts'
import { addCommunityListItem } from './add.mts'
import { removeCommunityListItem } from './remove.mts'
import { getCommunityListItemCountsCached } from './get.mts'

describe('community list count cache', () => {
  it('reports eviction failures without rejecting committed additions or removals', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const topic = await insertTestTopic({
      createdById: owner.id,
      name: community.slug,
      slug: community.slug,
    })
    const failure = new Error('Community counts unavailable')
    const original = ValkeyCache.deleteFromCaches
    const spy = vi.spyOn(ValkeyCache, 'deleteFromCaches').mockImplementation(groups => {
      if (
        groups.some(
          group =>
            group.cache === caches.community_list_item_counts && group.keys.includes(community.id),
        )
      )
        return Promise.reject(failure)
      return original.call(ValkeyCache, groups)
    })
    try {
      const item = await addCommunityListItem(owner.id, community.id, 'topic', topic)
      await removeCommunityListItem(owner.id, community.id, item.id, 'topic')
      expect(
        sentryCaptureExceptionMock.mock.calls.filter(([error]) => error === failure),
      ).toHaveLength(2)
    } finally {
      spy.mockRestore()
    }
  })

  it.each(['add', 'remove'] as const)(
    'evicts only the counts after a committed %s',
    async action => {
      const owner = await createTestUser()
      const community = await insertTestCommunity({ createdById: owner.id })
      const topicId = await insertTestTopic({
        createdById: owner.id,
        name: community.slug,
        slug: community.slug,
      })
      const item =
        action === 'remove'
          ? await insertTestCommunityListItem({
              communityId: community.id,
              itemType: 'topic',
              entityId: topicId,
            })
          : null
      const before = action === 'add' ? 0 : 1
      const [entity] = await getCommunityByAnyCachedBatch([community.id])
      await caches.communities.set(community.id, entity)
      await caches.communities.set(community.slug, entity)
      await caches.community_list_item_counts.set(community.id, {
        topic: before,
        post: 0,
        url: 0,
        url_hostname: 0,
        rss_feed: 0,
      })

      await using query = await beginTransaction()
      if (item) await removeCommunityListItem(owner.id, community.id, item.id, 'topic', { query })
      else await addCommunityListItem(owner.id, community.id, 'topic', topicId, { query })
      expect(await caches.community_list_item_counts.get(community.id)).toMatchObject({
        topic: before,
      })
      await query.commit()

      expect(await caches.community_list_item_counts.get(community.id)).toBeNull()
      expect(await getCommunityListItemCountsCached(community.id)).toMatchObject({
        topic: 1 - before,
      })
      for (const key of [community.id, community.slug]) {
        expect(await caches.communities.get(key)).toMatchObject({ id: community.id })
      }
    },
  )
})
