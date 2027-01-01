import { searchRssFeedItemsCached } from '@services/entity-fetch/search-caches'
import { getRssFeedItemByIdCachedBatch, getTopicByAnyCachedBatch } from '@services/entity-fetch'
import { searchPrimaryEnabledRssFeedIdsByTopicIdsCached } from '@services/rss-feeds/search-by-topic-ids'
import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import { buildRssXml, type RssChannel, type RssItem } from './xml-builder.mts'
import { getNewsWebsubLinks, type FeedFilters } from './websub/feed-links.mts'
import { escapeHtml } from '@ts-shared/utils/html'
import { validateTopicSearchTerms } from '@services/search-params'

export interface NewsFeedOptions {
  topicSlugs?: string[]
  sourceTopicSlugs?: string[]
  categoryTopicSlugs?: string[]
  limit?: number
  apiKey?: string
}

function buildChannelTitle(topicNames: string[]): string {
  if (topicNames.length > 0) {
    return `${topicNames.join(', ')} - News`
  }
  return 'Latest News'
}

function buildChannelDescription(topicNames: string[]): string {
  if (topicNames.length > 0) {
    return `Recent news in ${topicNames.join(', ')}`
  }
  return 'Recent news'
}

export async function buildNewsFeed(options: NewsFeedOptions): Promise<string> {
  const { topicSlugs, sourceTopicSlugs, categoryTopicSlugs, limit = 25 } = options
  const baseUrl = SITEMAP_CONFIG.BASE_URL

  validateTopicSearchTerms({ topicSlugs, sourceTopicSlugs, categoryTopicSlugs }, [
    'topicSlugs',
    'sourceTopicSlugs',
    'categoryTopicSlugs',
  ])

  // Look up topics if topicSlugs provided
  const topicIds: string[] = []
  const topicNames: string[] = []
  const canonicalSlugs: FeedFilters<'/rss/news'> = {}
  if (topicSlugs && topicSlugs.length > 0) {
    const topicLookups = await getTopicByAnyCachedBatch(topicSlugs)
    for (const topic of topicLookups) {
      if (topic) {
        topicIds.push(topic.id)
        canonicalSlugs.topics = topic.slug
        topicNames.push(topic.name)
      }
    }
  }

  const categoryTopicIds: string[] = []
  if (categoryTopicSlugs && categoryTopicSlugs.length > 0) {
    const categoryTopicLookups = await getTopicByAnyCachedBatch(categoryTopicSlugs)
    for (const topic of categoryTopicLookups) {
      if (topic) {
        categoryTopicIds.push(topic.id)
        canonicalSlugs.category_topic = topic.slug
        topicNames.push(topic.name)
      }
    }
  }

  const rssFeedIds: string[] = []
  if (sourceTopicSlugs && sourceTopicSlugs.length > 0) {
    const sourceTopicLookups = await getTopicByAnyCachedBatch(sourceTopicSlugs)
    canonicalSlugs.sources = sourceTopicLookups[0]?.slug
    const sourceTopicIds = sourceTopicLookups.flatMap(t => (t ? [t.id] : []))
    if (sourceTopicIds.length > 0) {
      rssFeedIds.push(...(await searchPrimaryEnabledRssFeedIdsByTopicIdsCached(sourceTopicIds)))
    }
  }

  // The search ignores an empty id list, so a filter that matched nothing must not reach it.
  const hasUnmatchedFilter =
    (!!topicSlugs?.length && topicIds.length === 0) ||
    (!!categoryTopicSlugs?.length && categoryTopicIds.length === 0) ||
    (!!sourceTopicSlugs?.length && rssFeedIds.length === 0)

  const { results } = hasUnmatchedFilter
    ? { results: [] }
    : await searchRssFeedItemsCached({
        topic_ids: topicIds.length > 0 ? topicIds : undefined,
        category_topic_ids: categoryTopicIds.length > 0 ? categoryTopicIds : undefined,
        rss_feed_ids: rssFeedIds.length > 0 ? rssFeedIds : undefined,
        limit,
      })

  const websub = getNewsWebsubLinks(options, canonicalSlugs)

  if (results.length === 0) {
    const channel: RssChannel = {
      title: buildChannelTitle(topicNames),
      link: baseUrl,
      description: buildChannelDescription(topicNames),
      lastBuildDate: new Date(),
      websub,
    }
    return buildRssXml(channel, [])
  }

  // Fetch full item data
  const itemIds = results.map(r => r.id)
  const items = await getRssFeedItemByIdCachedBatch(itemIds)

  const validItems = items.filter(
    (item): item is NonNullable<typeof item> => !!item && !!(item.data.link || item.url?.url),
  )

  const rssItems: RssItem[] = validItems.map(item => ({
    title: item.data.title || 'Untitled',
    link: item.data.link || item.url?.url || '',
    // Feed readers treat a description as HTML.
    description: escapeHtml(item.data.description ?? ''),
    pubDate: item.published_at,
    guid: item.data.link || item.url?.url || '',
    categories: item.categories?.map(c => c.category_text) ?? [],
  }))

  const channel: RssChannel = {
    title: buildChannelTitle(topicNames),
    link: baseUrl,
    description: buildChannelDescription(topicNames),
    lastBuildDate: new Date(),
    websub,
  }

  return buildRssXml(channel, rssItems)
}
