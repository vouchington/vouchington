import { createHash } from 'node:crypto'
import { parseFeedDocument } from '@vouchington/rss-parser'
import type CrawlerRss from '@services/crawler-rss'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  ensureTestRssFeedEnabled,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers/entities/rss-feeds'
import { getTestWebsubSubscription } from '@voucha/test-helpers/rss-feed-websub'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { fetchRssFeed } from '../fetch.mts'
import { rssFeedWebsubConfig } from '../websub/config.mts'

async function fetchFeedWithHub() {
  const { id } = await insertTestRssFeedDirect({})
  await ensureTestRssFeedEnabled(id)
  const xml = `<rss version="2.0"><channel><title>${id}</title></channel></rss>`
  const crawlerRss = vi.fn<typeof CrawlerRss>().mockResolvedValue({
    responseCode: 200,
    feed: parseFeedDocument(Buffer.from(xml)).feed,
    contentSha256: createHash('sha256').update(xml).digest(),
    headers: { etag: null, lastModified: null, link: '<https://hub.example/>; rel="hub"' },
  })
  await fetchRssFeed(id, 0, null, 0, { crawlerRss, checkRssFeedCrawlable: async () => true })
  return id
}

describe('fetchRssFeed WebSub discovery', () => {
  it('stores the hub that the response advertises', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, { is_enabled: true }))
    const subscription = await getTestWebsubSubscription(await fetchFeedWithHub())
    expect(subscription).toMatchObject({ hub_url: 'https://hub.example/', attempt_count: 0 })
  })

  it('stores nothing by default, while the feature is off', async () => {
    expect(await getTestWebsubSubscription(await fetchFeedWithHub())).toBeNull()
  })
})
