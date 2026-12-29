import type { ViewHostname } from '@services/urls-hostnames/types'
import type { ViewRssFeed } from '@services/rss-feeds/types'
import { getCachedItemRows } from '@services/rss-feed-items/get-cached'
import { getRssFeedByIdCachedBatch } from './rss-feeds.mts'

export async function getRssFeedItemByIdCachedBatch(ids: string[]) {
  const freshFeeds = new Map<string, ViewRssFeed>()
  const hosts = new Map<string, ViewHostname>()
  const rows = await getCachedItemRows(ids, freshFeeds, hosts)
  const feedIds = new Set<string>()
  for (const row of rows) {
    if (!row) continue
    feedIds.add(row.rss_feed.id)
    for (const source of row.rss_feed_sources ?? []) feedIds.add(source.id)
  }
  const feeds = await getRssFeedByIdCachedBatch([...feedIds], freshFeeds, hosts)
  const byId = new Map<string, ViewRssFeed>()
  for (const feed of feeds) {
    if (!feed) continue
    // Withholding retires public delivery but leaves the stored topic image IDs intact.
    byId.set(feed.id, {
      ...feed,
      topic: {
        ...feed.topic,
        logo_image_id: feed.topic.logo_image_placement?.image_id ?? null,
        hero_image_id: feed.topic.hero_image_placement?.image_id ?? null,
      },
    })
  }
  return rows.map(row => {
    if (!row) return null
    const feed = byId.get(row.rss_feed.id)
    if (!feed) return null
    return {
      ...row,
      rss_feed: feed,
      rss_feed_sources: row.rss_feed_sources?.flatMap(source => byId.get(source.id) ?? []),
    }
  })
}
