import { describe, it, onTestFinished, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { rssWebsubPublisherConfig } from '@services/rss-xml/websub/config'
import './index.mts'

function reader(isEnabled: boolean) {
  vi.stubEnv('SITEMAP_BASE_URL', 'http://voucha.test')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  onTestFinished(
    overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
      is_enabled: isEnabled,
      published_requests_per_minute: 5,
    }),
  )
  return createRequest().set('Host', 'voucha.test')
}

describe('Published RSS request limits', () => {
  it.each([false, true])('counts a five-feed burst with publishing enabled = %s', async enabled => {
    const client = reader(enabled)
    await client.get('/rss/posts').expect(200)
    await client.get('/rss/posts?user=alice').expect(200)
    await client.get('/rss/posts?post_type=review&user=alice').expect(200)
    await client.get('/rss/posts?topics=books').expect(enabled ? 200 : 429)
    await client.get('/rss/posts?post_type=review&topics=books').expect(enabled ? 200 : 429)
    await client.get('/rss/posts').expect(429)
    if (!enabled) return
    for (const query of [
      '?user=alice&post_type=review',
      '?topics=books&extra=1',
      '?post_type=review',
    ]) {
      await client.get(`/rss/posts${query}`).expect(200)
    }
    await client.get('/rss/posts?topics=books,music').expect(429)
    await client.get('/rss/news').expect(200)
  })

  it('limits all news shapes together and keeps normalized, foreign and mixed URLs ordinary', async () => {
    const client = reader(true)
    for (const query of ['', '?topics=books', '?sources=books', '?category_topic=books', '']) {
      await client.get(`/rss/news${query}`).expect(200)
    }
    await client.get('/rss/news').expect(429)
    await client.get('/rss/news').set('Host', 'other.test').expect(200)
    await client.get('/rss/news').set('x-voucha-rss-normalized', '1').expect(200)
    await client.get('/rss/news?topics=books&sources=books').expect(200)
    await client.get('/rss/news?topics=books%2Cmusic').expect(429)
  })

  it('uses the configured ordinary allowance for canonical URLs while publishing is off', async () => {
    const client = reader(false)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, { requests_per_minute: 1 }),
    )
    await client.get('/rss/posts').expect(200)
    await client.get('/rss/posts?user=alice').expect(429)
  })
})
