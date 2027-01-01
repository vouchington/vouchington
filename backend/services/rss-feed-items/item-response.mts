import { proxyRssFeedCoverArt } from '@modules/rss-feed-cover-art/proxy-cover-art'
import type { RssFeedItemToUpsert, ViewRssFeedItem } from './types.mts'

type EmbeddedTopic = NonNullable<ViewRssFeedItem['categories'][number]['topic']>

/**
 * The fields of an item that an API reply sends. Media files, durations and thumbnails are in the
 * item's embed and thumbnail sidecars, so the reply does not repeat the stored columns.
 */
export function rssFeedItemResponse(
  item: ViewRssFeedItem & { lingua_rs_detected_language?: string | null },
) {
  return {
    __entity_type: item.__entity_type,
    id: item.id,
    published_at: item.published_at,
    media_type: item.media_type,
    lingua_rs_detected_language: item.lingua_rs_detected_language,
    data: itemData(item.data),
    url: { id: item.url.id, url: item.url.url },
    rss_feed: itemFeed(item.rss_feed),
    categories: item.categories.map(category => ({
      id: category.id,
      category_text: category.category_text,
      topic: category.topic && itemTopic(category.topic),
    })),
  }
}

function itemData(data: RssFeedItemToUpsert) {
  return {
    title: data.title,
    description: data.description,
    markdown: data.markdown,
    video_platform: data.video_platform,
    player_url: data.player_url,
    'media:statistics': data['media:statistics'],
    'media:starRating': data['media:starRating'],
  }
}

function itemFeed(feed: ViewRssFeedItem['rss_feed']) {
  const { podcast_show: show } = proxyRssFeedCoverArt(feed)
  return {
    __entity_type: feed.__entity_type,
    id: feed.id,
    title: feed.title,
    feed_type: feed.feed_type,
    topic: itemTopic(feed.topic),
    podcast_show: show ? { cover_art_url: show.cover_art_url } : null,
  }
}

function itemTopic(topic: Pick<EmbeddedTopic, 'id' | 'name' | 'slug' | 'topic_type'>) {
  return { id: topic.id, name: topic.name, slug: topic.slug, topic_type: topic.topic_type }
}
