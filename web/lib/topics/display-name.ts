import type { MessageKey, Translator } from '@ts-shared/ui-messages'

function parseSourceTopicName(name: string): { title: string; url: string | null } {
  // Match terminated URL: "Title (https://...)" or "(https://...)". The URL may hold parens, and
  // spaces when an import supplied them; a space before a paren means the link was part of the title.
  const terminatedMatch = /^([\s\S]*?)\((https?:\/\/(?:\S| (?!\())*)\)\s*$/.exec(name)
  if (terminatedMatch) {
    return { title: terminatedMatch[1]!.trim(), url: terminatedMatch[2]! }
  }
  // Match truncated URL where closing paren was lost to 255-char truncation
  const truncatedMatch = /^([\s\S]*?)\((https?:\/\/\S*)$/.exec(name)
  if (truncatedMatch) {
    return { title: truncatedMatch[1]!.trim(), url: truncatedMatch[2]! }
  }
  return { title: name, url: null }
}

function getSourceKindKey({
  url,
  feedType,
}: {
  url: string | null
  feedType?: 'article' | 'podcast' | 'video' | 'mixed'
}): MessageKey {
  if (url) {
    try {
      const { hostname } = new URL(url)
      if (
        hostname === 'youtube.com' ||
        hostname.endsWith('.youtube.com') ||
        hostname === 'youtu.be'
      ) {
        return 'shared.sourceKind.youtubeChannel'
      }
    } catch {
      // invalid URL, fall through
    }
  }
  if (feedType === 'podcast') return 'shared.sourceKind.podcast'
  if (feedType === 'video') return 'shared.sourceKind.video'
  return 'shared.sourceKind.newsSource'
}

export function getTopicDisplayName(
  topic: { name: string; topic_type: string },
  t: Translator,
  options?: { feedType?: 'article' | 'podcast' | 'video' | 'mixed' },
): string {
  if (topic.topic_type !== 'rss_feed') return topic.name
  const { title, url } = parseSourceTopicName(topic.name)
  const label = t(getSourceKindKey({ url, feedType: options?.feedType }))
  return title ? `${title} (${label})` : `(${label})`
}

/** The name without its address or kind. A source without a title is called by its host. */
export function getTopicDisplayTitle(topic: { name: string; topic_type: string }): string {
  if (topic.topic_type !== 'rss_feed') return topic.name
  const { title, url } = parseSourceTopicName(topic.name)
  if (title || !url) return title
  return URL.canParse(url) ? new URL(url).hostname : url.replace(/^https?:\/\//, '')
}

interface RssFeedDisplayProps {
  title: string | null
  feed_type: 'article' | 'podcast' | 'video' | 'mixed'
  rss_feed_url: { url: string }
  home_page_url: { url: string } | null
  topic: { name: string; topic_type: string }
}

/**
 * Returns the display title for an RSS feed source, always including the kind-label suffix.
 * Example: "Planet Money (Podcast)", "Level1Techs (YouTube Channel)", "NPR (News Source)".
 * Uses the home_page_url host (or feed URL host as fallback) for YouTube detection, so
 * YouTube feeds show "(YouTube Channel)" regardless of feed_type.
 */
export function getRssFeedDisplayTitle(feed: RssFeedDisplayProps, t: Translator): string {
  const base =
    feed.title?.trim() ||
    parseSourceTopicName(feed.topic.name).title ||
    t('shared.sourceKind.untitled')
  const label = t(
    getSourceKindKey({
      url: feed.home_page_url?.url ?? feed.rss_feed_url.url,
      feedType: feed.feed_type,
    }),
  )
  return `${base} (${label})`
}
