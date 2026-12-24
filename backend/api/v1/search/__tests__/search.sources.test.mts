import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as anonymousCacheGeneration from '@services/entity-cache/anonymous-cache-generation'
import type { PrivateUser } from '@services/users/types'
import { createRandomString, createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { disableTestRssFeed, insertTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'

describe('GET /api/v1/search sources', () => {
  let viewer: PrivateUser

  beforeAll(async () => {
    viewer = await createTestUser()
  })

  beforeEach(() => {
    // Signed-out searches share a cache with the other test files.
    vi.spyOn(anonymousCacheGeneration, 'getAnonymousCacheGeneration').mockResolvedValue(
      crypto.randomUUID(),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function createSource(title: string, feedType: 'article' | 'podcast' | 'video') {
    const slug = `src-${createRandomString(10).toLowerCase()}`
    const topicId = await insertTestTopic({ name: title, slug, createdById: viewer.id })
    const id = await insertTestRssFeed({
      topicId,
      title,
      feedType,
      homePageUrl: `https://${slug}.example.com/`,
    })
    return { id, topicId, slug }
  }

  async function search(query: Record<string, string>, as: PrivateUser | null) {
    const request = createRequest()
    if (as) await request.authenticateAs(as)
    const { body } = await request.get('/api/v1/search').query(query).expect(200)
    return body
  }

  it.each(['signed-in', 'signed-out'])('finds sources of every kind for a %s viewer', async who => {
    const word = `src${createRandomString(9).toLowerCase()}`
    const created = await Promise.all([
      createSource(`${word} news`, 'article'),
      createSource(`${word} show`, 'podcast'),
      createSource(`${word} channel`, 'video'),
    ])

    const body = await search({ q: word }, who === 'signed-in' ? viewer : null)

    expect(body.sources.map((source: { id: string }) => source.id).toSorted()).toEqual(
      created.map(source => source.id).toSorted(),
    )
    const podcast = body.sources.find((source: { id: string }) => source.id === created[1].id)
    expect(podcast).toEqual({
      id: created[1].id,
      title: `${word} show`,
      feed_type: 'podcast',
      rss_feed_url: { url: expect.stringMatching(/^https:\/\/feed-/) },
      home_page_url: { url: `https://${created[1].slug}.example.com/` },
      topic: expect.objectContaining({ id: created[1].topicId, slug: created[1].slug }),
    })
  })

  it('shows a source once, without its topic', async () => {
    const word = `src${createRandomString(9).toLowerCase()}`
    const [source, plainTopicId] = await Promise.all([
      createSource(word, 'article'),
      insertTestTopic({ name: `${word} plain`, slug: `${word}-plain`, createdById: viewer.id }),
    ])

    const body = await search({ q: word }, viewer)

    expect(body.sources.map((found: { id: string }) => found.id)).toEqual([source.id])
    expect(body.topics.map((topic: { id: string }) => topic.id)).toEqual([plainTopicId])
  })

  it('leaves out disabled and undiscoverable sources', async () => {
    const word = `src${createRandomString(9).toLowerCase()}`
    const [disabled, hidden, visible] = await Promise.all([
      createSource(`${word} disabled`, 'article'),
      createSource(`${word} hidden`, 'article'),
      createSource(`${word} visible`, 'article'),
    ])
    await Promise.all([
      disableTestRssFeed(disabled.id),
      setTestRssFeedDiscoverable(hidden.id, false),
    ])

    const body = await search({ q: word, group: 'sources' }, viewer)

    expect(body.sources.map((source: { id: string }) => source.id)).toEqual([visible.id])
    expect(body.topics).toEqual([])
    expect(body.people).toEqual([])
  })
})
