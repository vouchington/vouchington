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
  it('keeps media in data and omits duplicate columns and feed redirect targets', async () => {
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
      cover_art_url: null,
      is_explicit: false,
    })
    const link = `https://example.com/${guid}`
    const [url] = await addUrls(null, [link])
    const id = await insertTestRssFeedItem({
      rssFeedId,
      urlId: url!.id,
      guid,
      itemData: { guid, link, video_id: 'abc', video_platform: 'youtube' },
      contentSha256: Buffer.alloc(32, 3),
    })
    await setRssFeedItemVideoMetadata(id, { videoId: 'abc', videoPlatform: 'youtube' })
    const { body } = await createRequest().get(`/api/v1/rss-feed-items/${id}`).expect(200)
    const item = body.rss_feed_item
    expect(item).toMatchObject({
      media_type: 'video',
      data: { video_id: 'abc', video_platform: 'youtube' },
      rss_feed: { podcast_show: { description: 'Weekly interviews' } },
    })
    expect(Object.keys(item).toSorted()).toEqual([
      '__entity_type',
      'categories',
      'data',
      'guid',
      'id',
      'lingua_rs_detected_language',
      'media_type',
      'published_at',
      'rss_feed',
      'rss_feed_sources',
      'url',
    ])
    expect(item.rss_feed_sources).toHaveLength(1)
    expect(item.rss_feed).not.toHaveProperty('canonical_rss_feed_id')
    expect(item.rss_feed_sources[0]).not.toHaveProperty('canonical_rss_feed_id')
  })
})
