import { describe, it, expect } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  insertTestTopic,
  insertTestRssFeed,
  createTestUser,
  safeUsername,
} from '@voucha/test-helpers'

import { bookmarkEntity } from '@services/bookmarks'
import { upsertPodcastShow } from '@services/rss-feeds/podcast-show'

describe('GET /api/v1/rss-feeds — authenticated sidecars with bookmarks', () => {
  it('returns the podcast description and bookmark for a followed topic', async () => {
    const random = Math.random().toString(36).slice(2, 8)
    const user = await createTestUser({ username: safeUsername(`rss-bkmk-owner-${random}`) })
    const viewer = await createTestUser({
      username: safeUsername(`rss-bkmk-viewer-${random}`),
    })
    const topicId = await insertTestTopic({
      name: `RSS Bkmk Topic ${random}`,
      slug: `rss-bkmk-topic-${random}`,
      createdById: user.id,
    })
    const id = await insertTestRssFeed({
      feedType: 'podcast',
      topicId,
      title: `RSS Bkmk Feed ${random}`,
    })
    const description = 'Weekly interviews'
    await upsertPodcastShow(id, {
      description,
      cover_art_url: null,
      itunes_author: null,
      itunes_owner_name: null,
      itunes_owner_email: null,
      itunes_type: null,
      is_explicit: false,
    })
    // Viewer bookmarks (follows) the topic so topicBookmarks is non-empty → sidecars.bookmarks assigned
    await bookmarkEntity(viewer, 'topic', { id: topicId }, 'follow')

    const request = createRequest()
    await request.authenticateAs(viewer)
    const response = await request.get(`/api/v1/rss-feeds?topic=${topicId}`).expect(200)

    expect(response.body.results).toMatchObject([{ id, podcast_show: { description } }])
    expect(response.body.topic_elections).toBeDefined()
    expect(response.body.hostname_elections).toBeDefined()
    expect(response.body.bookmarks).toBeDefined()
    expect(response.body.bookmarks[topicId]).toBeDefined()
  })
})
