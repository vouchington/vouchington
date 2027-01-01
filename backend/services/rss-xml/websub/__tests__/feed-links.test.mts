import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestTopic, createTestUserDirect } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import { buildNewsFeed } from '../../news-feed.mts'
import { buildPostsRssFeed } from '../../posts-feed.mts'
import { rssWebsubPublisherConfig } from '../config.mts'

const HUB_URL = 'https://hub.example/publish'

function readLinks(xml: string): Record<string, string> {
  return Object.fromEntries(
    [...xml.matchAll(/<atom:link\b[^>]*>/g)].map(([tag]) => [
      /rel="([^"]+)"/.exec(tag)![1],
      /href="([^"]+)"/.exec(tag)![1]!.replaceAll('&amp;', '&'),
    ]),
  )
}

function expectedLinks(path: string) {
  return { hub: HUB_URL, self: new URL(path, SITEMAP_CONFIG.BASE_URL).toString() }
}

describe('WebSub links in our feeds', () => {
  let restoreConfig: () => void

  beforeEach(() => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
      is_enabled: true,
      hub_url: HUB_URL,
    })
  })

  afterEach(() => restoreConfig())

  it('names the hub in the unfiltered feeds and in the feeds of one entity', async () => {
    const [topic, user] = await Promise.all([createTestTopic(), createTestUserDirect()])
    const { slug } = topic
    const username = user.username!
    const topicSlugs = [slug]

    expect(readLinks(await buildPostsRssFeed({ limit: 1 }))).toMatchObject(
      expectedLinks('/rss/posts'),
    )
    expect(readLinks(await buildPostsRssFeed({ topicSlugs }))).toEqual(
      expectedLinks(`/rss/posts?topics=${slug}`),
    )
    expect(readLinks(await buildPostsRssFeed({ topicSlugs, postType: 'review' }))).toEqual(
      expectedLinks(`/rss/posts?post_type=review&topics=${slug}`),
    )
    expect(readLinks(await buildPostsRssFeed({ username }))).toEqual(
      expectedLinks(`/rss/posts?user=${username}`),
    )
    expect(readLinks(await buildNewsFeed({ limit: 1 }))).toEqual(expectedLinks('/rss/news'))
    expect(readLinks(await buildNewsFeed({ topicSlugs }))).toEqual(
      expectedLinks(`/rss/news?topics=${slug}`),
    )
    expect(readLinks(await buildNewsFeed({ sourceTopicSlugs: topicSlugs }))).toEqual(
      expectedLinks(`/rss/news?sources=${slug}`),
    )
    expect(readLinks(await buildNewsFeed({ categoryTopicSlugs: topicSlugs }))).toEqual(
      expectedLinks(`/rss/news?category_topic=${slug}`),
    )
  })

  it('names one self address however the topic was written', async () => {
    const topic = await createTestTopic()
    expect(readLinks(await buildPostsRssFeed({ topicSlugs: [topic.id] }))).toEqual(
      expectedLinks(`/rss/posts?topics=${topic.slug}`),
    )
  })

  it('names no hub in feeds that are never pinged', async () => {
    const [topic, other, user] = await Promise.all([
      createTestTopic(),
      createTestTopic(),
      createTestUserDirect(),
    ])
    const topicSlugs = [topic.slug]
    const feeds = await Promise.all([
      buildPostsRssFeed({ topicSlugs: [topic.slug, other.slug] }),
      buildPostsRssFeed({ topicSlugs, username: user.username! }),
      buildPostsRssFeed({ topicSlugs, apiKey: 'test-key' }),
      buildPostsRssFeed({ topicSlugs: ['missing-topic-slug'] }),
      buildPostsRssFeed({ postType: 'review', limit: 1 }),
      buildNewsFeed({ topicSlugs, categoryTopicSlugs: [other.slug] }),
      buildNewsFeed({ topicSlugs, apiKey: 'test-key' }),
      buildNewsFeed({ topicSlugs: ['missing-topic-slug'] }),
    ])
    for (const xml of feeds) expect(readLinks(xml)).not.toHaveProperty('hub')
  })

  it('names no hub while publishing is off', async () => {
    restoreConfig()
    restoreConfig = overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
      is_enabled: false,
    })
    expect(readLinks(await buildNewsFeed({ limit: 1 }))).toEqual({})
  })
})
