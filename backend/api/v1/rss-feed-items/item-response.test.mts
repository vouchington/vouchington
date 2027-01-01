import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestRssFeed,
  insertTestRssFeedItem,
  insertTestTopic,
} from '@voucha/test-helpers'
import { setRssFeedItemVideoMetadata } from '@voucha/test-helpers/entities/rss-feed-items'
import { addUrls } from '@services/urls'
import { upsertPodcastShow } from '@services/rss-feeds/podcast-show'

describe('RSS item response', () => {
  it('sends only the fields a client reads, with the article as HTML and proxied cover art', async () => {
    const user = await createTestUser()
    const guid = crypto.randomUUID()
    const topicId = await insertTestTopic({
      name: `Podcast ${guid}`,
      slug: `podcast-${guid}`,
      createdById: user.id,
    })
    const rssFeedId = await insertTestRssFeed({ topicId, title: 'Weekly', feedType: 'podcast' })
    await upsertPodcastShow(rssFeedId, {
      description: 'Weekly interviews',
      itunes_author: 'Host',
      itunes_owner_name: null,
      itunes_owner_email: null,
      itunes_type: 'episodic',
      cover_art_url: 'https://example.com/cover.jpg',
      is_explicit: false,
    })
    const link = `https://example.com/${guid}`
    const [url] = await addUrls(null, [link])
    const id = await insertTestRssFeedItem({
      rssFeedId,
      urlId: url!.id,
      guid,
      itemData: {
        guid,
        link,
        title: 'Episode',
        markdown: 'Saved **article**',
        video_id: 'abc',
        video_platform: 'youtube',
        'feed:extra': 'kept in storage only',
      },
      contentSha256: Buffer.alloc(32, 3),
    })
    await setRssFeedItemVideoMetadata(id, { videoId: 'abc', videoPlatform: 'youtube' })
    const { body } = await createRequest().get(`/api/v1/rss-feed-items/${id}`).expect(200)
    expect(body.rss_feed_item).toEqual({
      __entity_type: 'rss_feed_item',
      id,
      published_at: expect.any(String),
      media_type: 'video',
      lingua_rs_detected_language: null,
      data: { title: 'Episode', video_platform: 'youtube' },
      url: { id: url!.id, url: link },
      rss_feed: {
        __entity_type: 'rss_feed',
        id: rssFeedId,
        title: 'Weekly',
        feed_type: 'podcast',
        topic: {
          id: topicId,
          name: `Podcast ${guid}`,
          slug: `podcast-${guid}`,
          topic_type: 'topic',
        },
        podcast_show: { cover_art_url: expect.stringMatching(/^https?:\/\/[^/]+\/sideload\//) },
      },
      categories: [],
    })
    expect(body.content_html).toContain('<strong>article</strong>')
  })
})
