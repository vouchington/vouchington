import { randomUUID, createHash } from 'node:crypto'
import { getAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import {
  countCapturedQueriesByAnnotation,
  withCapturedTestQueries,
} from '@voucha/test-helpers/query-capture'
import { it, expect, beforeAll, describe } from 'vitest'
import { getStoryById } from '@services/feeds/rss-feed-items/get-story-by-id'
import { isStoryItem, getStoriesByIdBatch, getStoryItemSummaries } from './get.mts'
import { getPostStoryIdsByStoryIds, getVisiblePostStoryIdsByStoryIds } from './get-post-stories.mts'
import { createStory } from './create.mts'
import {
  insertTestStory,
  insertTestPost,
  createTestUserDirect,
  insertTestRssFeedItem,
  createTestUrlWithHostname,
  setTestItemStoryId,
  archivePostForTopHashtagTest,
} from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { createPostStory } from './update.mts'

describe('get', () => {
  let story1: Awaited<ReturnType<typeof insertTestStory>>
  let story2: Awaited<ReturnType<typeof insertTestStory>>

  beforeAll(async () => {
    ;[story1, story2] = await Promise.all([
      insertTestStory({ title: 'Story One' }),
      insertTestStory({ title: 'Story Two' }),
    ])
  })

  it('getStoryById returns story by id', async () => {
    const story = await getStoryById(story1.id)
    expect(story!.id).toBe(story1.id)
    expect(story!.title).toBe('Story One')
  })

  it('getStoryById returns null for unknown id', async () => {
    const story = await getStoryById(randomUUID())
    expect(story).toBeNull()
  })

  it('createStory creates a story with nulls', async () => {
    const story = await createStory()
    expect(story.id).toBeTruthy()
    expect(story.title).toBeNull()
    expect(story.cluster_reason).toBeNull()
    expect(story.official_rss_feed_item_id).toBeNull()
    expect(story.official_locked_at).toBeNull()
    expect(story.deleted_at).toBeNull()
  })

  it('createStory stores and returns cluster_reason', async () => {
    const reason = 'Both articles cover the same product launch event'
    const story = await createStory({ title: 'Cluster Reason Test', cluster_reason: reason })
    expect(story.cluster_reason).toBe(reason)

    const fetched = await getStoryById(story.id)
    expect(fetched!.cluster_reason).toBe(reason)
  })

  it('isStoryItem rejects an absent item', async () => {
    const newStory = await insertTestStory()
    await expect(isStoryItem(newStory.id, randomUUID())).resolves.toBe(false)
  })

  it('checks only the requested item and rejects another story membership', async () => {
    const [feed, urlId] = await Promise.all([createTestRssFeed({}), createTestUrlWithHostname()])
    const itemData = { title: `Membership ${randomUUID()}` }
    const itemId = await insertTestRssFeedItem({
      rssFeedId: feed.id,
      urlId,
      guid: randomUUID(),
      itemData,
      contentSha256: createHash('sha256').update(JSON.stringify(itemData)).digest(),
    })
    await setTestItemStoryId(itemId, story1.id)
    await expect(isStoryItem(story1.id, itemId)).resolves.toBe(true)
    await expect(isStoryItem(story2.id, itemId)).resolves.toBe(false)
    await setTestItemStoryId(itemId, null)
    await expect(isStoryItem(story1.id, itemId)).resolves.toBe(false)
  })

  it('getStoryItemSummaries falls back to media descriptions', async () => {
    const [feed, urlId] = await Promise.all([createTestRssFeed({}), createTestUrlWithHostname()])
    const random = Math.random().toString(36).slice(2, 10)
    const itemData = {
      guid: `media-summary-${random}`,
      title: `Media Summary Item ${random}`,
      link: `https://example.com/media-summary-${random}`,
      description: 'Story summary from YouTube media description.',
    }
    const itemId = await insertTestRssFeedItem({
      rssFeedId: feed.id,
      urlId,
      guid: itemData.guid,
      itemData,
      contentSha256: createHash('sha256').update(JSON.stringify(itemData)).digest(),
    })
    const story = await insertTestStory({ title: 'Media Summary Story' })
    expect(itemId.localeCompare(story.id)).toBeLessThan(0)
    await setTestItemStoryId(itemId, story.id)

    await expect(getStoryItemSummaries(story.id)).resolves.toContainEqual({
      title: itemData.title,
      summary: 'Story summary from YouTube media description.',
    })
  })

  it('getStoriesByIdBatch returns null for unknown ids', async () => {
    const results = await getStoriesByIdBatch([randomUUID(), randomUUID()])
    expect(results).toHaveLength(2)
    expect(results[0]).toBeNull()
    expect(results[1]).toBeNull()
  })

  it('getStoriesByIdBatch preserves order', async () => {
    const results = await getStoriesByIdBatch([story2.id, story1.id])
    expect(results[0]!.id).toBe(story2.id)
    expect(results[1]!.id).toBe(story1.id)
  })

  it('getStoriesByIdBatch returns empty array for empty input', async () => {
    const results = await getStoriesByIdBatch([])
    expect(results).toEqual([])
  })
})

describe('getPostStoryIdsByStoryIds', () => {
  let feedId: string
  let urlId: string

  beforeAll(async () => {
    const [feed, testUrlId] = await Promise.all([
      createTestRssFeed({}),
      createTestUrlWithHostname(),
    ])
    feedId = feed.id
    urlId = testUrlId
  })

  async function insertItemForStory(storyId: string): Promise<string> {
    const random = Math.random().toString(36).slice(2, 10)
    const itemData = { title: `Test Article ${random}`, link: `https://example.com/${random}` }
    const contentSha256 = createHash('sha256').update(JSON.stringify(itemData)).digest()
    const itemId = await insertTestRssFeedItem({
      rssFeedId: feedId,
      urlId,
      guid: `get-test-${random}`,
      itemData,
      contentSha256,
    })
    await setTestItemStoryId(itemId, storyId)
    return itemId
  }

  it('returns empty record for empty input', async () => {
    const result = await getPostStoryIdsByStoryIds([])
    expect(result).toEqual({})
  })

  it('returns correct mapping for an existing story-post link', async () => {
    const testUser = await createTestUserDirect()
    const story = await insertTestStory({ title: 'Post Story Mapping Test' })
    await insertItemForStory(story.id)

    const postId = await insertTestPost({
      title: 'Post Story Mapping Test Post',
      slug: randomUUID(),
      createdById: testUser!.id,
      markdown: '',
      postType: 'story',
    })
    await createPostStory(postId, story.id, testUser!.id)
    const result = await getPostStoryIdsByStoryIds([story.id])

    expect(result[story.id]).toBe(postId)
  })

  it('returns only stories that have a story_posts record (missing ones absent)', async () => {
    const testUser = await createTestUserDirect()
    const storyWithPost = await insertTestStory({ title: 'Story With Post' })
    const storyWithoutPost = await insertTestStory({ title: 'Story Without Post' })
    await insertItemForStory(storyWithPost.id)

    const postId = await insertTestPost({
      title: 'Story With Post Post',
      slug: randomUUID(),
      createdById: testUser!.id,
      markdown: '',
      postType: 'story',
    })
    await createPostStory(postId, storyWithPost.id, testUser!.id)
    const result = await getPostStoryIdsByStoryIds([storyWithPost.id, storyWithoutPost.id])

    expect(result[storyWithPost.id]).toBe(postId)
    expect(result[storyWithoutPost.id]).toBeUndefined()
    expect(Object.keys(result)).toHaveLength(1)
  })

  it('returns empty record when no stories have story_posts records', async () => {
    const story = await insertTestStory({ title: 'No Post Story' })
    const result = await getPostStoryIdsByStoryIds([story.id, randomUUID()])
    expect(result).toEqual({})
  })

  it('does not expose stale archived story-post mappings to anonymous readers', async () => {
    const testUser = await createTestUserDirect()
    const story = await insertTestStory({ title: 'Archived Story Post' })
    await insertItemForStory(story.id)
    const postId = await insertTestPost({
      title: 'Archived Story Post',
      slug: randomUUID(),
      createdById: testUser!.id,
      markdown: '',
      postType: 'story',
    })
    await createPostStory(postId, story.id, testUser!.id)
    await archivePostForTopHashtagTest(postId, testUser!.id)

    await expect(getVisiblePostStoryIdsByStoryIds(null, [story.id])).resolves.toEqual({})
  })

  it('uses a cached anonymous mapping and a live authenticated query', async () => {
    const user = await createTestUserDirect()
    const story = await insertTestStory({ title: `Cached story mapping ${randomUUID()}` })
    await insertItemForStory(story.id)
    const postId = await insertTestPost({
      title: `Cached story post ${randomUUID()}`,
      slug: randomUUID(),
      createdById: user.id,
      markdown: '',
      postType: 'story',
    })
    await createPostStory(postId, story.id, user.id)

    const generationBefore = await getAnonymousCacheGeneration()
    const first = await settleCacheFills(() =>
      withCapturedTestQueries(() => getVisiblePostStoryIdsByStoryIds(null, [story.id])),
    )
    const second = await withCapturedTestQueries(() =>
      getVisiblePostStoryIdsByStoryIds(null, [story.id]),
    )
    const generationAfter = await getAnonymousCacheGeneration()
    const authenticated = await withCapturedTestQueries(() =>
      getVisiblePostStoryIdsByStoryIds(user, [story.id]),
    )

    expect(first.result).toEqual({ [story.id]: postId })
    expect(second.result).toEqual({ [story.id]: postId })
    expect(authenticated.result).toEqual({ [story.id]: postId })
    expect(
      countCapturedQueriesByAnnotation(first.queries, 'getVisiblePostStoryIdsByStoryIds'),
    ).toBeGreaterThan(0)
    const stableGeneration = generationBefore === generationAfter
    const anonymousMappingQueries = countCapturedQueriesByAnnotation(
      second.queries,
      'getVisiblePostStoryIdsByStoryIds',
    )
    expect(stableGeneration ? anonymousMappingQueries : 0).toBe(0)
    expect(
      countCapturedQueriesByAnnotation(authenticated.queries, 'getVisiblePostStoryIdsByStoryIds'),
    ).toBeGreaterThan(0)
  })
})
