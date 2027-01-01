import dns from 'node:dns'
import * as http from '@modules/utils/http'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { createTestTopic, createTestUserDirect } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { buildPostsRssFeed } from '../../posts-feed.mts'
import { rssWebsubPublisherConfig } from '../config.mts'
import { pingHubForFeed } from '../ping-hub.mts'

const HUB_URL = 'https://hub.example/publish'

function hubResponse(status: number) {
  return {
    response: new Response(null, { status }),
    responseSignal: new AbortController().signal,
  }
}

describe('pingHubForFeed', () => {
  let fetchWithTimeout: MockInstance<typeof http.fetchWithTimeout>
  let restoreConfig: () => void

  beforeEach(() => {
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)
    fetchWithTimeout = vi.spyOn(http, 'fetchWithTimeout').mockResolvedValue(hubResponse(204))
    restoreConfig = overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
      is_enabled: true,
      hub_url: HUB_URL,
    })
  })

  afterEach(() => {
    restoreConfig()
    vi.restoreAllMocks()
  })

  it('sends the addresses that the changed feeds give as their own', async () => {
    const topic = await createTestTopic()
    const feeds = await Promise.all([
      buildPostsRssFeed({ topicSlugs: [topic.slug] }),
      buildPostsRssFeed({ topicSlugs: [topic.slug], postType: 'review' }),
    ])
    const selfUrls = feeds.map(xml =>
      /<atom:link[^>]*href="([^"]+)"[^>]*rel="self"/.exec(xml)![1]!.replaceAll('&amp;', '&'),
    )

    await pingHubForFeed({ scope: 'posts_topic', id: topic.id, postType: 'review' })

    expect(fetchWithTimeout).toHaveBeenCalledTimes(1)
    const options = fetchWithTimeout.mock.calls[0]![0]
    expect(options).toMatchObject({
      url: HUB_URL,
      method: 'POST',
      resolvedAddresses: [{ address: '93.184.216.34', family: 4 }],
    })
    const form = new URLSearchParams(options.body as string)
    expect(form.get('hub.mode')).toBe('publish')
    expect(form.getAll('hub.url').toSorted()).toEqual(selfUrls.toSorted())
  })

  it('covers every other kind of feed', async () => {
    const [{ id, slug }, user] = await Promise.all([createTestTopic(), createTestUserDirect()])
    const paths = async (target: Parameters<typeof pingHubForFeed>[0]) =>
      (await pingHubForFeed(target)).pinged.map(url => url.slice(url.indexOf('/rss/')))

    expect(await paths({ scope: 'posts' })).toEqual(['/rss/posts'])
    expect(await paths({ scope: 'news' })).toEqual(['/rss/news'])
    expect(await paths({ scope: 'posts_user', id: user.id, postType: 'discussion' })).toEqual([
      `/rss/posts?user=${user.username}`,
      `/rss/posts?post_type=discussion&user=${user.username}`,
    ])
    expect(await paths({ scope: 'news_source_topic', id })).toEqual([
      `/rss/news?topics=${slug}`,
      `/rss/news?sources=${slug}`,
    ])
    expect(await paths({ scope: 'news_category_topic', id })).toEqual([
      `/rss/news?category_topic=${slug}`,
    ])
  })

  it('fails when the hub refuses, so the job is retried', async () => {
    fetchWithTimeout.mockResolvedValue(hubResponse(503))
    await expect(pingHubForFeed({ scope: 'posts' })).rejects.toMatchObject({ status: 503 })
  })

  it('fails when the hub redirects', async () => {
    fetchWithTimeout.mockResolvedValue(hubResponse(302))
    await expect(pingHubForFeed({ scope: 'posts' })).rejects.toThrow('status 302')
    expect(fetchWithTimeout).toHaveBeenCalledTimes(1)
  })

  it('sends nothing for a topic that is gone, or while publishing is off', async () => {
    const gone = '00000000-0000-7000-8000-000000000000'
    expect(await pingHubForFeed({ scope: 'news_category_topic', id: gone })).toEqual({ pinged: [] })
    restoreConfig()
    restoreConfig = overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
      is_enabled: false,
    })
    expect(await pingHubForFeed({ scope: 'posts' })).toEqual({ pinged: [] })
    expect(fetchWithTimeout).not.toHaveBeenCalled()
  })
})
