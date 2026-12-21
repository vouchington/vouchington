import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestTopic,
} from '@voucha/test-helpers'
import { caches } from '@services/entity-cache/caches'
import { getCommunityByAnyCached } from '../get-cached.mts'
import { addCommunityListItem } from './add.mts'
import { removeCommunityListItem } from './remove.mts'
import { getCommunityListItemCountsCached } from './get.mts'

describe('community list count cache', () => {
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
      const entity = await getCommunityByAnyCached(community.id)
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
