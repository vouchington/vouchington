import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import type { RSS_FEED_PARAMS } from '@ts-shared/cache/rss-feed-params'
import type { NewsFeedOptions } from '../news-feed.mts'
import type { PostsFeedOptions } from '../posts-feed.mts'
import { getPublisherHubUrl } from './config.mts'

export type FeedFilters<Path extends keyof typeof RSS_FEED_PARAMS> = Partial<
  Record<Exclude<(typeof RSS_FEED_PARAMS)[Path][number], 'after' | 'apikey'>, string>
>

export type WebsubLinks = { hubUrl: string; selfUrl: string }

/**
 * The one spelling of a feed's URL. A hub matches the pinged URL to the URL people subscribed to as
 * text, so the feed's self link and the ping must both come from here.
 */
export function getPublishedFeedUrl<Path extends keyof typeof RSS_FEED_PARAMS>(
  path: Path,
  filters: FeedFilters<Path> = {},
): string {
  const url = new URL(path, SITEMAP_CONFIG.BASE_URL)
  for (const [name, value] of Object.entries<string | undefined>(filters)) {
    if (value !== undefined) url.searchParams.set(name, value)
  }
  url.searchParams.sort()
  return url.toString()
}

function getWebsubLinks(selfUrl: string): WebsubLinks | undefined {
  const hubUrl = getPublisherHubUrl()
  return hubUrl === null ? undefined : { hubUrl, selfUrl }
}

/** Only the unfiltered feed and the feed of one topic or one member, with or without a post type. */
export function getPostsWebsubLinks(
  { topicSlugs = [], postType, username, after, apiKey }: PostsFeedOptions,
  [topics]: string[],
  user: string | null | undefined,
): WebsubLinks | undefined {
  const entityCount = topicSlugs.length + (username ? 1 : 0)
  if (after || apiKey || entityCount > 1 || (entityCount === 0 && postType)) return undefined
  if (username && !user) return undefined
  return getWebsubLinks(
    getPublishedFeedUrl('/rss/posts', { topics, user: user ?? undefined, post_type: postType }),
  )
}

/** Only the unfiltered feed and the feed of one topic. */
export function getNewsWebsubLinks(
  { topicSlugs = [], sourceTopicSlugs = [], categoryTopicSlugs = [], apiKey }: NewsFeedOptions,
  canonicalSlugs: FeedFilters<'/rss/news'>,
): WebsubLinks | undefined {
  const entityCount = topicSlugs.length + sourceTopicSlugs.length + categoryTopicSlugs.length
  const isResolved = Object.values(canonicalSlugs).filter(Boolean).length === entityCount
  if (apiKey || entityCount > 1 || !isResolved) return undefined
  return getWebsubLinks(getPublishedFeedUrl('/rss/news', canonicalSlugs))
}
