import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { caches } from '@services/entity-cache/caches'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createRandomString,
  createTestTopic,
  createTestUser,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { insertTestCommunity } from '../../test-helpers/entities/communities.mts'
import { insertTestCuratedAsideItem } from '../../test-helpers/entities/curated-aside-items.mts'
import { setCanonicalRssFeed } from '../../test-helpers/data-stores/psql/rss-feed-crawl-tiers.mts'
import { deleteTestRssFeedRow } from '../../test-helpers/rss-hard-delete-queries.mts'
import {
  readFeedSettingChangeIds,
  expectedFeedChildDelete,
  insertTestCommunityFeed,
  insertTestFeedRequest,
  readTestCommunityFeed,
  readTestFeedRequest,
  readTestFeedAside,
} from '../../test-helpers/rss-hard-delete-branch-queries.mts'
import type { RssFeedHardDeleteChildPhase } from '@queues/rss-feed-maintenance/types'
import { createRssFeed } from './create.mts'
import { getRssFeedById } from './get.mts'
import { hardDeleteRssFeedById } from './delete.mts'
import { hardDeleteRssFeedChildPage } from './hard-delete-child-page.mts'
import { listHardDeleteRssFeedNextPages } from './hard-delete-next-page.mts'

async function createFeed() {
  const hostname = `rss-child-${createRandomString(10)}.example.com`
  const topic = await createTestTopic({ hostname })
  const url = `https://${hostname}/feed.xml`
  const feed = await createRssFeed({
    provenance: WEB_PROVENANCE,
    skipRemoteValidation: true,
    rss_feed_url: url,
    topic_id: topic.id,
    title: 'RSS child cleanup',
  })
  onTestFinished(() => deleteTestRssFeedRow(feed.id))
  return { id: feed.id, url }
}

async function cleanChild(feedId: string, phase: RssFeedHardDeleteChildPhase, cursor: string) {
  await hardDeleteRssFeedById(feedId)
  await hardDeleteRssFeedChildPage(feedId, 'setting_changes')
  expect(await listHardDeleteRssFeedNextPages([feedId])).toMatchObject([{ phase, cursor }])
  const statements = await captureScopedTestQueries(() =>
    hardDeleteRssFeedChildPage(feedId, phase, cursor),
  )
  return statements.filter(({ text }) => text.includes('hardDeleteRssFeedChildPage:deleteRows'))
}

async function expectFinalization(feedId: string) {
  expect(await listHardDeleteRssFeedNextPages([feedId])).toMatchObject([{ phase: 'finalize' }])
}

describe('RSS feed child cleanup', () => {
  it('deletes the feed setting changes in candidate order', async () => {
    const feed = await createFeed()
    await hardDeleteRssFeedById(feed.id)
    const ids = await readFeedSettingChangeIds(feed.id)
    expect(ids.length).toBeGreaterThan(0)
    const statements = await captureScopedTestQueries(() =>
      hardDeleteRssFeedChildPage(feed.id, 'setting_changes'),
    )
    expect(
      statements.filter(({ text }) => text.includes('hardDeleteRssFeedChildPage:deleteRows')),
    ).toMatchObject([expectedFeedChildDelete('rss_feed_setting_changes', 'id', feed.id, ids)])
  })
  it('deletes the community list entry and advances to finalization', async () => {
    const feed = await createFeed()
    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id, list_type: 'follow' })
    const id = await insertTestCommunityFeed(feed.id, community.id, user.id)
    await caches.community_list_item_counts.set(community.id, {
      topic: 0,
      post: 0,
      rss_feed: 1,
      url: 0,
      url_hostname: 0,
    })
    expect(await cleanChild(feed.id, 'community_list_feeds', id)).toMatchObject([
      expectedFeedChildDelete('community_list_rss_feeds', 'id, community_id', feed.id, [id]),
    ])
    expect(await caches.community_list_item_counts.get(community.id)).toBeNull()
    expect(await readTestCommunityFeed(id)).toEqual([])
    await expectFinalization(feed.id)
  })

  it('deletes the curated aside and advances to finalization', async () => {
    const feed = await createFeed()
    const user = await createTestUser()
    const aside = await insertTestCuratedAsideItem({
      asideType: 'source',
      entityId: feed.id,
      createdById: user.id,
    })
    expect(await cleanChild(feed.id, 'curated_asides', aside.id)).toMatchObject([
      expectedFeedChildDelete('curated_aside_items', 'id, topic_id, community_id', feed.id, [
        aside.id,
      ]),
    ])
    expect(await readTestFeedAside(aside.id)).toEqual([])
    await expectFinalization(feed.id)
  })

  it('deletes the import request and advances to finalization', async () => {
    const feed = await createFeed()
    const user = await createTestUser()
    const id = await insertTestFeedRequest(feed.id, user.id, feed.url)
    expect(await cleanChild(feed.id, 'user_import_requests', id)).toMatchObject([
      expectedFeedChildDelete('user_import_requests', 'id, user_id', feed.id, [id]),
    ])
    expect(await readTestFeedRequest(id)).toEqual([])
    await expectFinalization(feed.id)
  })

  it('clears the canonical redirect and advances to finalization', async () => {
    const feed = await createFeed()
    const source = await createFeed()
    await setCanonicalRssFeed(source.id, feed.id)
    await cleanChild(feed.id, 'canonical_redirects', source.id)
    expect((await getRssFeedById(source.id))?.canonical_rss_feed_id).toBeNull()
    await expectFinalization(feed.id)
  })
})
