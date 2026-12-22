import type { RssFeedItem } from '@/types/rss-feed-items'
import type { UrlEmbed } from '@/types/api-responses'

export const ITEM_ID = '11111111-1111-4111-8111-111111111111'

export const rssFeedItem: RssFeedItem = {
  __entity_type: 'rss_feed_item',
  id: ITEM_ID,
  published_at: '2026-06-20T12:00:00Z',
  lingua_rs_detected_language: null,
  data: {
    link: 'https://www.youtube.com/watch?v=abc123',
    guid: 'yt:video:abc123',
    title: 'YouTube RSS video',
    contentSnippet: '<p>&nbsp;</p>',
    'media:description': 'Description from the YouTube RSS media payload.',
    video_platform: 'youtube',
    'media:statistics': { views: 12 },
  },
  url: { id: 'url-1', url: 'https://www.youtube.com/watch?v=abc123' },
  rss_feed: {
    __entity_type: 'rss_feed',
    id: 'feed-1',
    title: 'YouTube Feed',
    is_discoverable: true,
    feed_type: 'video',
    topic: {
      id: 'topic-1',
      name: 'Videos',
      slug: 'videos',
      topic_type: 'card',
    },
  },
  rss_feed_sources: [],
  categories: [],
}

export const videoEmbed: UrlEmbed = {
  rss_feed_item_id: ITEM_ID,
  source_url: rssFeedItem.url.url,
  media_type: 'video',
  video_id: 'abc123',
  video_platform: 'youtube',
  player_url: 'https://www.youtube-nocookie.com/embed/abc123',
  player_width: 640,
  player_height: 360,
  enclosure_url: null,
  enclosure_type: null,
  duration_seconds: null,
  thumbnail_url: null,
  title: 'Embedded video',
  description: null,
  provider_name: null,
  markdown: null,
  show_id: null,
  show_title: null,
  show_topic_slug: null,
  show_topic_type: null,
  embed_metadata: null,
  meta_tags: null,
  embed_oembed_url: null,
  embed_oembed_resolved_at: null,
}
