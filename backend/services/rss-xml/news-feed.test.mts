import { randomBytes, createHash } from 'node:crypto'
import { describe, expect, it, beforeEach } from 'vitest'
import {
  createTestUserDirect,
  insertTestTopic,
  insertTestRssFeed,
  insertTestRssFeedItem,
} from '@voucha/test-helpers'
import { addUrl } from '@services/urls'
import { updateRssFeedTiming } from '@voucha/test-helpers/entities/rss-feeds'
import { getTopicSearchTermLimit } from '@services/search-params/config'
import { buildNewsFeed } from './news-feed.mts'

const randomHex = () => randomBytes(4).toString('hex')

/** Extract all CDATA description blocks from RSS XML. */
function extractDescriptions(xml: string): string[] {
  const matches = [
    ...xml.matchAll(/<description>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/description>/g),
  ]
  return matches.map(m => m[1] ?? m[2] ?? '')
}

describe('news feed topic limit', () => {
  it('counts all three topic lists against one limit', async () => {
    const slugs = Array.from({ length: getTopicSearchTermLimit() - 1 }, (_, i) => `missing-${i}`)
    await expect(
      buildNewsFeed({ topicSlugs: slugs, sourceTopicSlugs: ['missing-source'] }),
    ).resolves.toContain('<rss')
    await expect(
      buildNewsFeed({
        topicSlugs: slugs,
        sourceTopicSlugs: ['missing-source'],
        categoryTopicSlugs: ['missing-category'],
      }),
    ).rejects.toMatchObject({ status: 400 })
  })
})

describe('news feed sanitization', () => {
  let sourceTopicSlug: string
  let topicId: string
  let feedId: string

  beforeEach(async () => {
    const user = await createTestUserDirect({ username: `rssnews${randomHex()}` })
    sourceTopicSlug = `rss-news-test-${randomHex()}`
    topicId = await insertTestTopic({
      name: `RSS News Test ${randomHex()}`,
      slug: sourceTopicSlug,
      createdById: user.id,
    })
    feedId = await insertTestRssFeed({ topicId, title: `Test News Feed ${randomHex()}` })
    await updateRssFeedTiming(feedId, new Date())
  })

  it('shows the plain-text description of an item as text', async () => {
    const random = randomHex()
    const urlObj = await addUrl(null, `https://example.com/news-${random}`, {
      content_type: 'text/html',
    })
    await insertTestRssFeedItem({
      rssFeedId: feedId,
      urlId: urlObj!.id,
      guid: `guid-${random}`,
      itemData: {
        title: `Test News Item ${random}`,
        link: `https://example.com/news-${random}`,
        description: 'Use <script> & <b> tags',
      },
      contentSha256: createHash('sha256').update(random).digest(),
    })

    const xml = await buildNewsFeed({ sourceTopicSlugs: [sourceTopicSlug] })

    expect(extractDescriptions(xml)).toContain('Use &lt;script&gt; &amp; &lt;b&gt; tags')
  })

  it('filters by multiple source topic slugs with one source feed lookup', async () => {
    const user = await createTestUserDirect({ username: `rsssourcemulti${randomHex()}` })
    const sourceSlugA = `rss-source-a-${randomHex()}`
    const sourceSlugB = `rss-source-b-${randomHex()}`
    const sourceTopicA = await insertTestTopic({
      name: `RSS Source A ${randomHex()}`,
      slug: sourceSlugA,
      createdById: user.id,
      topicType: 'rss_feed',
    })
    const sourceTopicB = await insertTestTopic({
      name: `RSS Source B ${randomHex()}`,
      slug: sourceSlugB,
      createdById: user.id,
      topicType: 'rss_feed',
    })
    const feedA = await insertTestRssFeed({
      topicId: sourceTopicA,
      title: `Source Feed A ${randomHex()}`,
    })
    const feedB = await insertTestRssFeed({
      topicId: sourceTopicB,
      title: `Source Feed B ${randomHex()}`,
    })
    await updateRssFeedTiming(feedA, new Date())
    await updateRssFeedTiming(feedB, new Date())

    const titleA = `Batched Source Item A ${randomHex()}`
    const titleB = `Batched Source Item B ${randomHex()}`
    await createFeedItem(feedA, titleA)
    await createFeedItem(feedB, titleB)

    const xml = await buildNewsFeed({ sourceTopicSlugs: [sourceSlugA, sourceSlugB], limit: 10 })

    expect(xml).toContain('Batched Source Item A')
    expect(xml).toContain('Batched Source Item B')
    expect(xml).toContain(titleA)
    expect(xml).toContain(titleB)
    expect([...xml.matchAll(/<item>/g)]).toHaveLength(2)
  })

  describe('a requested filter that matches nothing', () => {
    let title: string

    beforeEach(async () => {
      title = `Seeded Item ${randomHex()}`
      await createFeedItem(feedId, title)
    })

    // The filter that does match would return the item if the missing one were dropped.
    it.each([
      { missing: 'topicSlugs', matching: 'sourceTopicSlugs' },
      { missing: 'categoryTopicSlugs', matching: 'sourceTopicSlugs' },
      { missing: 'sourceTopicSlugs', matching: 'topicSlugs' },
    ] as const)('returns no items when no $missing exist', async ({ missing, matching }) => {
      const matched = await buildNewsFeed({ [matching]: [sourceTopicSlug] })
      const xml = await buildNewsFeed({
        [matching]: [sourceTopicSlug],
        [missing]: [`missing-${randomHex()}`],
      })

      expect(matched).toContain(title)
      expect(countItems(xml)).toBe(0)
    })

    it('returns no items when the source topic has no feed', async () => {
      const slug = `rss-no-feed-${randomHex()}`
      const user = await createTestUserDirect({ username: `rssnofeed${randomHex()}` })
      await insertTestTopic({ name: `No Feed ${randomHex()}`, slug, createdById: user.id })

      const xml = await buildNewsFeed({ topicSlugs: [sourceTopicSlug], sourceTopicSlugs: [slug] })

      expect(countItems(xml)).toBe(0)
    })

    it('still returns the items of the slugs in a list that do exist', async () => {
      const xml = await buildNewsFeed({
        sourceTopicSlugs: [sourceTopicSlug, `missing-${randomHex()}`],
      })

      expect(xml).toContain(title)
      expect(countItems(xml)).toBe(1)
    })
  })
})

function countItems(xml: string): number {
  return [...xml.matchAll(/<item>/g)].length
}

async function createFeedItem(rssFeedId: string, title: string): Promise<string> {
  const random = randomHex()
  const urlObj = await addUrl(null, `https://example.com/news-source-${random}`, {
    content_type: 'text/html',
  })
  return insertTestRssFeedItem({
    rssFeedId,
    urlId: urlObj!.id,
    guid: `source-guid-${random}`,
    itemData: {
      title,
      link: `https://example.com/news-source-${random}`,
      description: 'Source content',
    },
    contentSha256: createHash('sha256').update(random).digest(),
  })
}
