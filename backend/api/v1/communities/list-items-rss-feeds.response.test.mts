import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestRssFeed,
  insertTestTopic,
} from '@voucha/test-helpers'
import { upsertPodcastShow } from '@services/rss-feeds/podcast-show'

describe('community RSS feed list', () => {
  it('returns the podcast show without the feed redirect target on a community list', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const topicId = await insertTestTopic({
      createdById: owner.id,
      name: `Community podcast ${crypto.randomUUID()}`,
      slug: `community-podcast-${crypto.randomUUID()}`,
    })
    const id = await insertTestRssFeed({ topicId, title: 'Interviews', feedType: 'podcast' })
    await upsertPodcastShow(id, {
      description: 'Weekly interviews',
      cover_art_url: null,
      itunes_author: 'The host',
      itunes_owner_name: null,
      itunes_owner_email: null,
      itunes_type: 'episodic',
      is_explicit: false,
    })
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'rss_feed',
      entityId: id,
    })

    const { body } = await createRequest()
      .get(`/api/v1/communities/${community.slug}/list-items/rss-feeds`)
      .expect(200)
    expect(body.rss_feeds[id].podcast_show).toMatchObject({
      description: 'Weekly interviews',
      itunes_author: 'The host',
    })
    expect(body.rss_feeds[id]).not.toHaveProperty('canonical_rss_feed_id')
  })
})
