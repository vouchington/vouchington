import type { UrlEmbed } from '@/types/api-responses'

export function makeEmbed(overrides: Partial<UrlEmbed> = {}): UrlEmbed {
  return {
    rss_feed_item_id: null,
    source_url: null,
    media_type: 'article',
    video_id: null,
    video_platform: null,
    player_url: null,
    player_width: null,
    player_height: null,
    enclosure_url: null,
    enclosure_type: null,
    duration_seconds: null,
    thumbnail_url: null,
    title: null,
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
    ...overrides,
  }
}
