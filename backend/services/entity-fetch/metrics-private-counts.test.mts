import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  insertTestPost,
  markTestPostDeletedBy,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { profileCountConfig } from '@services/users/profile-count-cap'
import { Batch } from '@valkey/valkey-glide'
import { cacheValkeyClient } from '@data-stores/valkey/clients'
import { caches } from '@services/entity-cache/caches'
import { upsertRecentlyViewed } from '@services/recently-viewed'
import { fillValkeyCache } from '@voucha/test-helpers/valkey-cache-fill'
import { getOwnerProfileMetricsCached } from './metrics-owner-cache.mts'
import { getPrivateCounts } from './metrics-private-counts.mts'

async function insertSavedPost(ownerId: string, label: string): Promise<string> {
  const postId = await insertTestPost({
    createdById: ownerId,
    postType: 'discussion',
    title: `Private count target ${label}`,
    slug: `private-count-${label}-${ownerId}`,
    markdown: 'A post saved by its owner for the private count query.',
  })
  await insertEntityRelation('relation__user__save__post', ownerId, postId)
  return postId
}

describe('getPrivateCounts', () => {
  it('reads each viewed total once on an owner miss and refreshes it on a hit', async () => {
    const owner = await createTestUser()
    const direct = vi.spyOn(cacheValkeyClient, 'zcard')
    const batched = vi.spyOn(Batch.prototype, 'zcard')
    onTestFinished(() => {
      direct.mockRestore()
      batched.mockRestore()
    })
    const keys = ['rss_feed', 'rss_feed_item', 'topic'].map(
      type => `recently-viewed:user:${type}:${owner.id}`,
    )
    const reads = () =>
      [...direct.mock.calls, ...batched.mock.calls]
        .map(([key]) => String(key))
        .filter(key => key.endsWith(owner.id))
        .toSorted()
    await fillValkeyCache(caches.user_metrics_owner, owner.id, async () => {
      const cold = await getOwnerProfileMetricsCached(owner)
      expect(cold?.private_count?.topics_viewed).toBe(0)
    })
    expect(reads()).toEqual(keys)
    direct.mockClear()
    batched.mockClear()
    await upsertRecentlyViewed('topic', crypto.randomUUID(), null, owner.id)
    const warm = await getOwnerProfileMetricsCached(owner)
    expect(warm?.private_count).toMatchObject({
      topics_viewed: 1,
      rss_feed_items_viewed: 0,
      rss_feeds_viewed: 0,
    })
    expect(reads()).toEqual(keys)
  })

  it('counts only live saved posts through the keyed target lookup', async () => {
    const owner = await createTestUser()
    const postId = await insertSavedPost(owner.id, 'a')

    const live = await getPrivateCounts(owner.id, {})
    expect(live.private_count.posts_saved).toBe(1)
    expect(live.private_count_capped.posts_saved).toBe(false)

    await markTestPostDeletedBy(postId, owner.id)
    expect((await getPrivateCounts(owner.id, {})).private_count.posts_saved).toBe(0)
  })

  it('reports the cap and a capped flag when saved posts exceed the cap', async () => {
    await profileCountConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(profileCountConfig, { count_cap: 1 }))
    const owner = await createTestUser()
    await insertSavedPost(owner.id, 'a')
    await insertSavedPost(owner.id, 'b')

    const { private_count, private_count_capped } = await getPrivateCounts(owner.id, {})

    expect(private_count.posts_saved).toBe(1)
    expect(private_count_capped.posts_saved).toBe(true)
    expect(private_count_capped.posts_hidden).toBe(false)
  })
})
