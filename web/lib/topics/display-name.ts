import { getSourceTitle, parseSourceTopicName } from '@ts-shared/utils/source-topic-name'
import type { MessageKey, Translator } from '@ts-shared/ui-messages'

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
  const base = getSourceTitle(feed.title, feed.topic.name) || t('shared.sourceKind.untitled')
  const label = t(
    getSourceKindKey({
      url: feed.home_page_url?.url ?? feed.rss_feed_url.url,
      feedType: feed.feed_type,
    }),
  )
  return `${base} (${label})`
}
