import type { ViewRssFeed } from '@services/rss-feeds/types'
import { getTopicByAnyCachedBatch } from '@services/topics/get-cached'
import type { ViewHostname } from '@services/urls-hostnames/types'
import { getUrlHostnamesByAnyBatch } from '@services/urls-hostnames/get-batch'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'

// A publisher, category or host can appear on arbitrarily many feeds. Read each shared
// reference once per page, preserving the compact public projection of view_rss_feeds.
export async function refreshFeedReferences(
  rows: (ViewRssFeed | null | undefined)[],
  freshHosts: ReadonlyMap<string, ViewHostname>,
) {
  const topicIds = new Set<string>()
  const hostIds = new Set<string>()
  for (const row of rows) {
    if (!row) continue
    if (row.topic.referral_program_id) topicIds.add(row.topic.referral_program_id)
    if (row.publisher_type) topicIds.add(row.publisher_type.id)
    for (const category of row.categories ?? []) {
      if (category.topic_id) topicIds.add(category.topic_id)
    }
    hostIds.add(row.rss_feed_url.hostname.id)
    if (row.hostname) hostIds.add(row.hostname.id)
  }
  // Only feed and item misses supply fresh primary rows. Never seed the hostname cache from cached JSON.
  const readHosts = caches.url_hostnames.cacheGetByAnyBatch(
    fillFromPrimary(async (ids: string[]) => {
      const missing = ids.filter(id => !freshHosts.has(id))
      if (missing.length === 0) return ids.map(id => freshHosts.get(id))
      const loaded = await getUrlHostnamesByAnyBatch(missing)
      const found = new Map(loaded.flatMap(host => (host ? [[host.id, host] as const] : [])))
      return ids.map(id => freshHosts.get(id) ?? found.get(id) ?? null)
    }),
  )
  const [topics, hosts] = await Promise.all([
    getTopicByAnyCachedBatch([...topicIds]),
    readHosts([...hostIds]),
  ])
  const byTopic = new Map(topics.flatMap(topic => (topic ? [[topic.id, topic] as const] : [])))
  const byHost = new Map(hosts.flatMap(host => (host ? [[host.id, host] as const] : [])))
  return rows.map((row): ViewRssFeed | null => {
    if (!row) return null
    const host = byHost.get(row.rss_feed_url.hostname.id)
    if (!host) return null
    const site = row.hostname && byHost.get(row.hostname.id)
    const publisher = row.publisher_type && byTopic.get(row.publisher_type.id)
    return {
      ...row,
      topic: {
        ...row.topic,
        referral_program_slug: row.topic.referral_program_id
          ? (byTopic.get(row.topic.referral_program_id)?.slug ?? null)
          : null,
      },
      rss_feed_url: {
        ...row.rss_feed_url,
        hostname: {
          ...row.rss_feed_url.hostname,
          hostname: host.hostname,
          topic_id: host.topic_id,
        },
      },
      hostname:
        site && row.hostname
          ? { ...row.hostname, hostname: site.hostname, topic_id: site.topic_id }
          : null,
      home_page_url: site ? { url: `https://${site.hostname}/` } : null,
      publisher_type: publisher
        ? {
            id: publisher.id,
            name: publisher.name,
            slug: publisher.slug,
            topic_type: publisher.topic_type,
          }
        : null,
      categories: row.categories?.map(category => ({
        ...category,
        topic_slug: category.topic_id ? (byTopic.get(category.topic_id)?.slug ?? null) : null,
      })),
    }
  })
}
