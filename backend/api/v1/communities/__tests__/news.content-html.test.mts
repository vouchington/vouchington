import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createRandomString,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestRssFeedItem,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'

describe('GET /api/v1/communities/:slug/news', () => {
  it('returns the article text of every listed item', async () => {
    const user = await createTestUser()
    const random = createRandomString(8)
    const topic = await createTestTopic({ user })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const urlId = await insertTestUrl({
      url: `https://community-news-text-${random}.example.com/article`,
      hostnameId: await insertTestUrlHostname({
        hostname: `community-news-text-${random}.example.com`,
      }),
    })
    const itemId = await insertTestRssFeedItem({
      rssFeedId: feedId,
      urlId,
      guid: `community-news-text-${random}`,
      itemData: { title: `Community News Text ${random}`, markdown: `Text ${random}` },
      contentSha256: createHash('sha256').update(random).digest(),
    })
    const community = await insertTestCommunity({
      createdById: user.id,
      slug: `community-news-text-${random}`,
    })
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'rss_feed',
      entityId: feedId,
    })

    const response = await createRequest()
      .get(`/api/v1/communities/${community.slug}/news`)
      .expect(200)

    expect(response.body.rss_feed_item_content_html).toEqual({
      [itemId]: `<p>Text ${random}</p>`,
    })
  })
})
