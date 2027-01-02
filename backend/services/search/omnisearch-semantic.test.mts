import { describe, expect, it, vi } from 'vitest'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import {
  addDummyEmbeddingToPost,
  addDummyEmbeddingToRssFeedItem,
  createTestUser,
  createTestPost,
  insertTestRssFeedDirect,
  insertTestStory,
  setTestItemStoryId,
  insertEntityRelation,
  makeRandomEmbedding,
  makeNearbyEmbedding,
} from '@voucha/test-helpers'
import { upsertRssFeedItems } from '@services/rss-feed-items/upsert'
import * as flags from '@services/feature-flags'
import * as errors from '@modules/on-error'
import { fillMatches, queryEmbedding } from './omnisearch-semantic.mts'
import { searchOmnisearch } from './omnisearch.mts'

describe('default omnisearch', () => {
  it('reports a failed flag read without starting an embedding lookup', async () => {
    const currentUser = await createTestUser()
    const lookup = vi.fn<(query: string) => Promise<number[]>>()
    const failure = new Error('flag unavailable')
    using report = vi.spyOn(errors, 'default')
    using flag = vi.spyOn(flags, 'isFeatureFlagEnabled').mockRejectedValueOnce(failure)
    await expect(
      queryEmbedding({ currentUser, textSearchQuery: 'weather' }, lookup),
    ).resolves.toBeUndefined()
    expect(flag).toHaveBeenCalledWith('semanticOmnisearch')
    expect(report).toHaveBeenCalledExactlyOnceWith(failure)
    expect(lookup).not.toHaveBeenCalled()
  })

  it('keeps signed-in search lexical by default', async () => {
    const lookup = vi.fn<(query: string) => Promise<number[]>>(async () => makeRandomEmbedding())
    await searchOmnisearch(
      { currentUser: await createTestUser(), textSearchQuery: 'weather' },
      lookup,
    )
    expect(lookup).not.toHaveBeenCalled()
  })
})
describe('semantic omnisearch', () => {
  useFeatureFlags('semanticOmnisearch')

  it('keeps word matches when a semantic database read fails', async () => {
    const words = [{ id: crypto.randomUUID() }]
    const search = vi
      .fn<(vector: number[]) => Promise<typeof words>>()
      .mockRejectedValue(new Error('statement timeout'))
    const vector = makeRandomEmbedding()
    await expect(fillMatches(words, 3, Promise.resolve(vector), search)).resolves.toEqual(words)
    expect(search).toHaveBeenCalledWith(vector)
  })

  it('skips anonymous searches', async () => {
    const lookup = vi.fn<(query: string) => Promise<number[]>>(async () => makeRandomEmbedding())
    await searchOmnisearch({ textSearchQuery: 'weather' }, lookup)
    expect(lookup).not.toHaveBeenCalled()
  })

  it('shares a vector across both sections and excludes private, muted and blocked matches', async () => {
    const currentUser = await createTestUser()
    const user = await createTestUser()
    const vector = makeRandomEmbedding()
    const lookup = vi.fn<(query: string) => Promise<number[]>>(async () => vector)
    const textSearchQuery = `weather${crypto.randomUUID().replaceAll('-', '')}`
    const word = await createTestPost({ user, title: textSearchQuery, markdown: textSearchQuery })
    const post = await createTestPost({ user, title: 'Rain', markdown: 'Storms approaching' })
    const hidden = await createTestPost({
      user,
      title: 'Snow',
      markdown: 'Cold front',
      privacy: 'private',
      broadcast: 'followers',
    })
    const muted = await createTestUser()
    const blocked = await createTestUser()
    await insertEntityRelation('relation__user__mute__user', currentUser.id, muted.id)
    await insertEntityRelation('relation__user__block__user', currentUser.id, blocked.id)
    const mutedPost = await createTestPost({ user: muted, title: 'Clouds', markdown: 'Overcast' })
    const blockedPost = await createTestPost({
      user: blocked,
      title: 'Hail',
      markdown: 'Icy roads',
    })
    for (const row of [post, hidden, mutedPost, blockedPost])
      await addDummyEmbeddingToPost(row.id, { embedding: makeNearbyEmbedding(vector) })
    const feed = await insertTestRssFeedDirect({})
    const [item, article, alternate] = await upsertRssFeedItems(
      feed.id,
      ['Sunshine', textSearchQuery, 'Another forecast'].map(title => ({
        title,
        link: `https://example.com/${crypto.randomUUID()}`,
        guid: crypto.randomUUID(),
        pubDate: new Date().toISOString(),
      })),
    )
    const story = await insertTestStory({})
    await setTestItemStoryId(article.id, story.id)
    await setTestItemStoryId(alternate.id, story.id)
    for (const row of [item, alternate])
      await addDummyEmbeddingToRssFeedItem(row.id, { embedding: makeNearbyEmbedding(vector) })
    const result = await searchOmnisearch({ currentUser, textSearchQuery, limit: 10 }, lookup)
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(result.posts.map(row => row.id)).toEqual([word.id, post.id])
    expect(result.news.map(row => row.id)).toEqual([article.id, item.id])
    expect(result.news[0]).not.toHaveProperty('storyId')
  })

  it.each(['failure', 'timeout'])('preserves word matches on %s', async mode => {
    const currentUser = await createTestUser()
    const textSearchQuery = `rain${crypto.randomUUID().replaceAll('-', '')}`
    const post = await createTestPost({
      user: currentUser,
      title: textSearchQuery,
      markdown: textSearchQuery,
    })
    const lookup = vi.fn<(query: string) => Promise<number[]>>(async () => {
      if (mode === 'failure') throw new Error('quota exceeded')
      return Promise.withResolvers<number[]>().promise
    })
    const result = await searchOmnisearch({ currentUser, textSearchQuery }, lookup)
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(result.posts.map(row => row.id)).toContain(post.id)
  })
})
