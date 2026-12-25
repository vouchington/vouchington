import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestRetentionWindow,
  createTestUser,
  insertTestCommunity,
  insertTestRssFeed,
  insertTestTopic,
  softDeleteUserAt,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  collectValkeyEvictions,
  expectValkeyEviction,
} from '@voucha/test-helpers/valkey-cache-eviction'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { caches } from '@services/entity-cache/caches'
import { updateCommunity } from '@services/communities/update'
import { createCuratedItem } from '@services/curated-aside-items/create'
import { deleteCuratedItem } from '@services/curated-aside-items/delete'
import { reorderCuratedItems } from '@services/curated-aside-items/reorder'
import type { CuratedAsideType } from '@services/curated-aside-items/types'
import { getRetentionCutoffDate } from '@services/data-retention/cleanup-options'
import { cleanupSoftDeletedUser } from '@services/data-retention/cleanup-soft-deleted-user'
import { hardDeleteRssFeedById, softDeleteRssFeedById } from '@services/rss-feeds/delete'
import { hardDeleteRssFeedChildPage } from '@services/rss-feeds/hard-delete-child-page'
import { updateRssFeedById } from '@services/rss-feeds/update'

type Item = {
  id: string
  entity_id: string
  position: number
  created_by_id: string | null
  entity_data: { id: string } | null
}

async function seedTopic(createdById: string) {
  const suffix = randomUUID().slice(0, 12)
  return insertTestTopic({ name: `Aside ${suffix}`, slug: `aside-${suffix}`, createdById })
}

async function seedFeed(createdById: string) {
  const topicId = await seedTopic(createdById)
  return insertTestRssFeed({ topicId, title: `Aside feed ${randomUUID().slice(0, 8)}` })
}

/**
 * Other test files that write curated items evict these shared entries too, so assert each write's
 * own eviction rather than priming an entry and waiting for the fill.
 */
function evicting<T>(type: CuratedAsideType, write: () => PromiseLike<T>): Promise<T> {
  return expectValkeyEviction(caches.curated_aside_items, type, write)
}

/** Purges a freshly soft-deleted account and reports which curated lists the purge evicted. */
async function purge(userId: string) {
  const window = createTestRetentionWindow()
  await softDeleteUserAt(userId, window.firstEligibleDate)
  return collectValkeyEvictions(caches.curated_aside_items, () =>
    cleanupSoftDeletedUser(
      userId,
      getRetentionCutoffDate(window.retentionDays, window.now),
      window.lowerBoundDate,
    ),
  )
}

/** The route's items among `ids`, in the order it serves them. */
async function served(type: CuratedAsideType, ...ids: string[]): Promise<Item[]> {
  const response = await createRequest().get(`/api/v1/curated-aside-items?type=${type}`).expect(200)
  return (response.body.curated_aside_items as Item[]).filter(item => ids.includes(item.id))
}

describe('curated aside items cache', () => {
  it('shows an added item, a new order and a removal', async () => {
    const admin = await createTestUser({ administrator: true })
    const [firstTopic, secondTopic] = await Promise.all([seedTopic(admin.id), seedTopic(admin.id)])
    const first = await createCuratedItem(admin, 'topic', firstTopic, 20000)

    const second = await evicting('topic', () =>
      createCuratedItem(admin, 'topic', secondTopic, 20001),
    )
    const ids = [first.id, second.id]
    expect((await served('topic', ...ids)).map(item => item.id)).toEqual(ids)

    await evicting('topic', () => reorderCuratedItems(admin, 'topic', [second.id, first.id]))
    expect((await served('topic', ...ids)).map(item => item.id)).toEqual([second.id, first.id])

    await evicting('topic', () => reorderCuratedItems(admin, 'topic', [first.id]))
    expect((await served('topic', first.id))[0]?.position).toBe(0)

    await evicting('topic', () => deleteCuratedItem(admin, first.id))
    expect((await served('topic', ...ids)).map(item => item.id)).toEqual([second.id])
  })

  it('follows a curated topic into the topic it is merged into', async () => {
    const admin = await createTestUser({ administrator: true })
    const [sourceId, destinationId] = await Promise.all([seedTopic(admin.id), seedTopic(admin.id)])
    const item = await createCuratedItem(admin, 'topic', sourceId, 20000)

    await evicting('topic', () => mergeTopicIdsForTest(admin, sourceId, destinationId))

    const [moved] = await served('topic', item.id)
    expect(moved).toMatchObject({ entity_id: destinationId, entity_data: { id: destinationId } })
  })

  it('unresolves a soft-deleted feed and one being hard-deleted', async () => {
    const admin = await createTestUser({ administrator: true })
    const [softId, hardId] = await Promise.all([seedFeed(admin.id), seedFeed(admin.id)])
    const soft = await createCuratedItem(admin, 'source', softId, 20000)
    const hard = await createCuratedItem(admin, 'source', hardId, 20001)

    await evicting('source', () => softDeleteRssFeedById(softId))
    expect((await served('source', soft.id))[0]?.entity_data).toBeNull()

    await evicting('source', () => hardDeleteRssFeedById(hardId))
    expect((await served('source', hard.id))[0]?.entity_data).toBeNull()

    await evicting('source', () => hardDeleteRssFeedChildPage(hardId, 'curated_asides'))
    expect(await served('source', hard.id)).toEqual([])
  })

  it('drops the curator of a purged account from only the lists that named it', async () => {
    const admin = await createTestUser({ administrator: true })
    const curator = await createTestUser({ administrator: true })
    const item = await createCuratedItem(curator, 'topic', await seedTopic(admin.id), 20000)

    const { result, evicted } = await purge(curator.id)

    expect(result).toMatchObject({ deleted: 1 })
    expect(evicted).toEqual(
      caches.curated_aside_items.getPhysicalCacheKeys(['topic']).serializedKeys,
    )
    expect((await served('topic', item.id))[0]?.created_by_id).toBeNull()
  })

  it('keeps every list when a purged account has no curated item left', async () => {
    const admin = await createTestUser({ administrator: true })
    const curator = await createTestUser({ administrator: true })
    const item = await createCuratedItem(curator, 'topic', await seedTopic(admin.id), 20000)
    await deleteCuratedItem(curator, item.id)

    const { result, evicted } = await purge(curator.id)

    expect(result).toMatchObject({ deleted: 1 })
    expect(evicted).toEqual([])
  })

  // Entity data is not in the aside's entry, so these rely on each entity cache's own eviction.
  it('unresolves a feed once it is disabled', async () => {
    const admin = await createTestUser({ administrator: true })
    const feedId = await seedFeed(admin.id)
    const item = await createCuratedItem(admin, 'source', feedId, 20000)
    expect((await served('source', item.id))[0]?.entity_data).toMatchObject({ id: feedId })

    await expectValkeyEviction(caches.rss_feeds, feedId, () =>
      updateRssFeedById(feedId, { is_enabled: false }),
    )

    expect((await served('source', item.id))[0]?.entity_data).toBeNull()
  })

  it('unresolves a community once it is private', async () => {
    const admin = await createTestUser({ administrator: true })
    const community = await insertTestCommunity({ createdById: admin.id })
    const item = await createCuratedItem(admin, 'community', community.id, 20000)
    expect((await served('community', item.id))[0]?.entity_data).toMatchObject({ id: community.id })

    await expectValkeyEviction(caches.communities, community.id, () =>
      updateCommunity(admin, community.id, { visibility: 'private' }),
    )

    expect((await served('community', item.id))[0]?.entity_data).toBeNull()
  })
})
