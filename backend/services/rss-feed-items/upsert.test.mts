import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { insertTestRssFeedDirect } from '@voucha/test-helpers'
import { readClassifierRunDispatcherJobsForTest } from '@voucha/test-helpers/classifier-run-queue-jobs'
import { TAGGING_CLASSIFIER_SLUG } from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { STORY_CLUSTERING_CLASSIFIER_SLUG } from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { getSubjectClassifierRunRequestFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { hasTestRetainedIdentityRoot } from '@voucha/test-helpers/entities/retained-identities'
import {
  createTestUrlRankingItemIdentity,
  insertTestUrlRankingItems,
  upsertTestUrlRankingItems,
} from '@voucha/test-helpers/entities/url-ranking-batches'
import { insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { createRssFeedItemEmbeddingContent } from './content.mts'
import { getRssFeedItemById } from './get.mts'
import { upsertRssFeedItemContent } from './upsert-queries.mts'
import { upsertRssFeedItems } from './upsert.mts'

const inputFor = (guid: string, title: string) => ({
  guid,
  link: `https://upsert-request-${guid}.example.com/article`,
  title,
})

const requestsOf = (rssFeedItemId: string) =>
  getSubjectClassifierRunRequestFacts({ postId: null, rssFeedItemId }, TAGGING_CLASSIFIER_SLUG)

describe('RSS item retained identity registration', () => {
  it('registers a direct insert after an all-conflict content upsert in the same transaction', async () => {
    const link = `https://upsert-registration-${randomUUID()}.example.com/article`
    const url = await insertTestUrlDirect(null, link)
    if (!url) throw new Error('Failed to create RSS item URL')
    const item = { urlId: url.id, isoDate: '2025-01-01T00:00:00Z' }
    const existingIds = await insertTestUrlRankingItems(url.hostname.id, [item, item])
    const newId = await createTestUrlRankingItemIdentity(url.hostname.id)
    expect(await hasTestRetainedIdentityRoot('rss_feed_item', newId)).toBe(false)

    const identities = existingIds.map(id => ({ id, guid: id }))
    const updates = identities.map(({ guid }) => {
      const feedItem = { guid, link, title: 'Revised title' }
      const { content_sha256 } = createRssFeedItemEmbeddingContent(feedItem)
      return {
        feedItem,
        content_sha256,
        source_sha256: content_sha256,
        url_id: url.id,
        playback: null,
      }
    })
    await withCommittedPostgresTransactionForTest(async query => {
      const upserted = await upsertRssFeedItemContent(query, identities, updates)
      expect(upserted).toHaveLength(identities.length)
      expect(upserted).toEqual(
        expect.arrayContaining(
          identities.map(({ id }) => expect.objectContaining({ id, previous_url_id: url.id })),
        ),
      )

      await upsertTestUrlRankingItems([{ ...item, id: newId }], query)
    })

    expect(await hasTestRetainedIdentityRoot('rss_feed_item', newId)).toBe(true)
  })
})

describe('upsertRssFeedItems requests C6 for each item (real PG)', () => {
  it('writes one pending request at the item content digest, with no dispatcher queued', async () => {
    const feed = await insertTestRssFeedDirect({})
    const guid = randomUUID()

    const [item] = await upsertRssFeedItems(feed.id, [inputFor(guid, 'First title')])

    const stored = await getRssFeedItemById(item!.id)
    const requests = await requestsOf(item!.id)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ run_identity_id: null, no_work_at: null, stale_at: null })
    expect(
      requests[0]!.input_sha256.equals(
        createRssFeedItemEmbeddingContent(stored!.data).content_sha256,
      ),
    ).toBe(true)
    expect(await readClassifierRunDispatcherJobsForTest(item!.id)).toEqual([])
  })

  it('keeps that one request when the same content is upserted again', async () => {
    const feed = await insertTestRssFeedDirect({})
    const guid = randomUUID()
    const [item] = await upsertRssFeedItems(feed.id, [inputFor(guid, 'Stable title')])

    await upsertRssFeedItems(feed.id, [inputFor(guid, 'Stable title')])

    expect(await requestsOf(item!.id)).toHaveLength(1)
  })

  it('stales the request for replaced content and requests the new content', async () => {
    const feed = await insertTestRssFeedDirect({})
    const guid = randomUUID()
    const [item] = await upsertRssFeedItems(feed.id, [inputFor(guid, 'Original title')])

    await upsertRssFeedItems(feed.id, [inputFor(guid, 'Revised title')])

    const requests = await requestsOf(item!.id)
    expect(requests).toHaveLength(2)
    expect(requests.filter(request => request.stale_at === null)).toHaveLength(1)
    expect(requests.filter(request => request.stale_at !== null)).toHaveLength(1)
  })
})

describe('upsertRssFeedItems requests C9 story clustering for each item (real PG)', () => {
  const storyRequestsOf = (rssFeedItemId: string) =>
    getSubjectClassifierRunRequestFacts(
      { postId: null, rssFeedItemId },
      STORY_CLUSTERING_CLASSIFIER_SLUG,
    )

  it('writes its own pending request at the same digest as tagging, with no dispatcher queued', async () => {
    const feed = await insertTestRssFeedDirect({})

    const [item] = await upsertRssFeedItems(feed.id, [inputFor(randomUUID(), 'Clustered title')])

    const [story] = await storyRequestsOf(item!.id)
    const [tagging] = await requestsOf(item!.id)
    expect(story).toMatchObject({ run_identity_id: null, no_work_at: null, stale_at: null })
    expect(story!.input_sha256.equals(tagging!.input_sha256)).toBe(true)
    expect(await readClassifierRunDispatcherJobsForTest(item!.id)).toEqual([])
  })

  it('keeps one request for unchanged content and replaces it for revised content', async () => {
    const feed = await insertTestRssFeedDirect({})
    const guid = randomUUID()
    const [item] = await upsertRssFeedItems(feed.id, [inputFor(guid, 'Original title')])

    await upsertRssFeedItems(feed.id, [inputFor(guid, 'Original title')])
    expect(await storyRequestsOf(item!.id)).toHaveLength(1)

    await upsertRssFeedItems(feed.id, [inputFor(guid, 'Revised title')])

    const requests = await storyRequestsOf(item!.id)
    expect(requests).toHaveLength(2)
    expect(requests.filter(request => request.stale_at === null)).toHaveLength(1)
  })
})
