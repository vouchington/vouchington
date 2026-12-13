import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createRandomString,
  createTestTopic,
  createTestUser,
  getRssFeedImportRequestForTest,
  insertTestCommunity,
  insertTestCommunityListItem,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { createRssFeedImportRowForTest } from '@voucha/test-helpers/rss-feed-import-rows'
import { captureAddedPublicationEffectsForScope } from '@voucha/test-helpers/publication-effect-jobs'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import {
  getTestCuratedAsideItemState,
  insertTestCuratedAsideItem,
} from '@voucha/test-helpers/entities/curated-aside-items'
import {
  getTestRssFeedCategories,
  insertTestRssFeedCategory,
  setTestRssFeedCategoryTopicId,
} from '@voucha/test-helpers/entities/rss-feed-categories'
import { importSingleRssFeed } from '../user-import-export/import-rss-feeds.mts'
import { hardDeleteRssFeedById } from './delete.mts'
import { hardDeleteRssFeedChildPage } from './hard-delete-child-page.mts'
import { getRssFeedById } from './get.mts'
import { setCanonicalRssFeed } from './set-canonical.mts'
import { upsertRssFeedCategoriesChunk } from './category-upsert-chunk.mts'

describe('RSS feed child removal', () => {
  it('publishes the community of the deleted list entry only once', async () => {
    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    const feed = await createTestRssFeed({})
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'rss_feed',
      entityId: feed.id,
      addedById: user.id,
    })
    await hardDeleteRssFeedById(feed.id)
    const jobs = await captureAddedPublicationEffectsForScope(feed.id, () =>
      hardDeleteRssFeedChildPage(feed.id, 'community_list_feeds'),
    )
    expect(jobs.flatMap(job => job.keys)).toContainEqual({
      kind: 'impact_community',
      uuidValue: community.id,
    })
    const repeatedJobs = await captureAddedPublicationEffectsForScope(feed.id, async () => {
      await expect(
        hardDeleteRssFeedChildPage(feed.id, 'community_list_feeds'),
      ).resolves.toMatchObject({ removed: 0 })
    })
    expect(repeatedJobs).toEqual([])
  })

  it('publishes only the topic deleted after a category remap', async () => {
    const feed = await createTestRssFeed({})
    const nonce = createRandomString(14).toLowerCase()
    const original = await createTestTopic({ hostname: `original-${nonce}.example.com` })
    const replacement = await createTestTopic({ hostname: `replacement-${nonce}.example.com` })
    const categoryId = await insertTestRssFeedCategory(feed.id, nonce, original.id)
    await hardDeleteRssFeedById(feed.id)
    const restore = runBeforePostgresStatementForTest(
      '/* hardDeleteRssFeedChildPage:deleteRows */',
      () => setTestRssFeedCategoryTopicId(feed.id, categoryId, replacement.id),
    )
    onTestFinished(restore)
    const jobs = await captureAddedPublicationEffectsForScope(feed.id, () =>
      hardDeleteRssFeedChildPage(feed.id, 'feed_categories'),
    )
    expect(await getTestRssFeedCategories(feed.id)).toEqual([])
    expect(jobs.flatMap(job => job.keys)).toEqual([
      { kind: 'impact_topic', uuidValue: replacement.id },
    ])
  })

  it('deletes the curated source without removing another feed from the aside', async () => {
    const user = await createTestUser()
    const feed = await createTestRssFeed({})
    const other = await createTestRssFeed({})
    const target = await insertTestCuratedAsideItem({
      asideType: 'source',
      entityId: feed.id,
      createdById: user.id,
    })
    const retained = await insertTestCuratedAsideItem({
      asideType: 'source',
      entityId: other.id,
      createdById: user.id,
      position: 1,
    })
    await hardDeleteRssFeedById(feed.id)
    await expect(hardDeleteRssFeedChildPage(feed.id, 'curated_asides')).resolves.toEqual({
      removed: 1,
      hasMore: false,
    })
    expect(await getTestCuratedAsideItemState(target.id)).toBeNull()
    expect(await getTestCuratedAsideItemState(retained.id)).toMatchObject({ deleted_at: null })
  })

  it('publishes the author of a removed import request', async () => {
    const user = await createTestUser()
    const rssFeedUrl = `https://import-${createRandomString(14).toLowerCase()}.example.com/feed.xml`
    const feed = await createTestRssFeed({ rssFeedUrl })
    const importRowId = await createRssFeedImportRowForTest(user.id, rssFeedUrl)
    await importSingleRssFeed(user, WEB_PROVENANCE, rssFeedUrl, { importRowId })
    expect(await getRssFeedImportRequestForTest(user.id, feed.id)).toMatchObject({
      rss_feed_import_row_id: importRowId,
    })
    await hardDeleteRssFeedById(feed.id)
    const jobs = await captureAddedPublicationEffectsForScope(feed.id, () =>
      hardDeleteRssFeedChildPage(feed.id, 'user_import_requests'),
    )
    expect(jobs.flatMap(job => job.keys)).toContainEqual({
      kind: 'identity_author',
      uuidValue: user.id,
    })
    expect(await getRssFeedImportRequestForTest(user.id, feed.id)).toBeNull()
  })

  it('clears the redirect and publishes the surviving feed identity and topic', async () => {
    const source = await createTestRssFeed({})
    const target = await createTestRssFeed({})
    await setCanonicalRssFeed(source.id, target.id)
    await hardDeleteRssFeedById(target.id)
    const jobs = await captureAddedPublicationEffectsForScope(target.id, () =>
      hardDeleteRssFeedChildPage(target.id, 'canonical_redirects'),
    )
    expect(await getRssFeedById(source.id)).toMatchObject({ canonical_rss_feed_id: null })
    expect(jobs.flatMap(job => job.keys)).toEqual(
      expect.arrayContaining([
        { kind: 'identity_rss_feed', uuidValue: source.id },
        { kind: 'impact_topic', uuidValue: source.topic_id },
      ]),
    )
  })

  it('rejects an unknown phase on a pending deletion', async () => {
    const feed = await createTestRssFeed({})
    await hardDeleteRssFeedById(feed.id)
    // @ts-expect-error Exercise a malformed phase received at runtime.
    await expect(hardDeleteRssFeedChildPage(feed.id, 'unknown')).rejects.toThrow(
      'Unsupported RSS feed hard-delete phase unknown',
    )
  })
})

describe('RSS feed category writes', () => {
  it('rolls back a category write when another writer remaps it after the recheck', async () => {
    const feed = await createTestRssFeed({})
    const topic = await createTestTopic({ hostname: `remap-${createRandomString(10)}.example.com` })
    const category = createRandomString(14).toLowerCase()
    const id = await insertTestRssFeedCategory(feed.id, category, null)
    const restore = runBeforePostgresStatementForTest('/* upsertRssFeedCategories */', () =>
      setTestRssFeedCategoryTopicId(feed.id, id, topic.id),
    )
    onTestFinished(restore)
    await expect(upsertRssFeedCategoriesChunk(feed.id, [category])).rejects.toMatchObject({
      status: 409,
      message: 'RSS feed category topics changed during the category write',
    })
    expect(await getTestRssFeedCategories(feed.id)).toEqual([
      { category_text: category, topic_id: topic.id },
    ])
  })
})
