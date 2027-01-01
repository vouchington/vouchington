import { feedItemTopic } from './feed-projection.mts'
import { emptyFeedSidecars } from './rss-feed-items-data.mts'
import { pageInfo, rssFeedItem, timestamp, topic, user } from './data.mts'
import { publicNativeUrlEmbed } from './native-domain-url-data.mts'

const swiftPodcastEpisodeId = 'episode-1'

export const swiftPodcastEpisodeChaptersBody = {
  chapters: [
    {
      start_seconds: 0,
      end_seconds: 60,
      title: 'Intro',
      url: 'https://example.com/podcast-ep-1#intro',
      image_url: 'https://images.example.com/sideload/podcast-ep-1-chapter-intro.jpg?w=400',
      is_visible: true,
    },
    {
      start_seconds: 60,
      end_seconds: null,
      title: 'Main Segment',
      url: 'https://example.com/podcast-ep-1#main',
      image_url: 'https://images.example.com/sideload/podcast-ep-1-chapter-main.jpg?w=400',
      is_visible: false,
    },
  ],
}

export const swiftPodcastEpisodeBody = {
  ...emptyFeedSidecars,
  story_member_pages: {},
  story_post_ids: {},
  results: [
    {
      __entity_type: 'rss_feed_item',
      id: swiftPodcastEpisodeId,
      entity_id: swiftPodcastEpisodeId,
      delivery_type: 'direct',
      published_at: timestamp,
      story_id: null,
    },
  ],
  page_info: pageInfo,
  rss_feed_items: {
    [swiftPodcastEpisodeId]: {
      __entity_type: 'rss_feed_item',
      id: swiftPodcastEpisodeId,
      published_at: timestamp,
      media_type: 'audio',
      lingua_rs_detected_language: null,
      data: {
        description: 'A short podcast snippet',
        title: 'Test Podcast Episode 1',
      },
      url: {
        id: 'url-episode-1',
        url: 'https://example.com/podcast-ep-1',
      },
      rss_feed: {
        ...rssFeedItem.rss_feed,
        id: 'feed-podcast-1',
        title: 'Example Podcast Feed',
        feed_type: 'podcast',
        podcast_show: {
          cover_art_url: 'https://images.example.com/sideload/show-podcast-1-cover.jpg?w=400',
        },
      },
      categories: [
        {
          id: 'category-1',
          category_text: 'Travel',
          topic: { ...feedItemTopic(topic), name: 'Tech', slug: 'tech' },
        },
      ],
    },
  },
  rss_feed_item_elections: {
    [swiftPodcastEpisodeId]: {
      __entity_type: 'rss_feed_item_election',
      id: swiftPodcastEpisodeId,
      votes_count_down: 2,
      votes_count_up: 7,
      votes_score_net: 5,
    },
  },
  election_votes: {
    [swiftPodcastEpisodeId]: {
      __entity_type: 'election_vote',
      created_at: timestamp,
      entity_id: swiftPodcastEpisodeId,
      choice: 'like',
      user_id: user.id,
    },
  },
  rss_feed_item_thumbnail_url: {
    [swiftPodcastEpisodeId]: 'https://images.example.com/sideload/episode-1-thumbnail.jpg?w=400',
  },
  rss_feed_item_embeds: {
    [swiftPodcastEpisodeId]: {
      ...publicNativeUrlEmbed,
      rss_feed_item_id: swiftPodcastEpisodeId,
      source_url: 'https://example.com/podcast-ep-1',
      media_type: 'audio',
      video_id: null,
      video_platform: null,
      player_url: null,
      player_width: null,
      player_height: null,
      enclosure_url: 'https://example.com/podcast-ep-1.mp3',
      enclosure_type: 'audio/mpeg',
      duration_seconds: 1830,
      thumbnail_url: 'https://images.example.com/sideload/episode-1-thumbnail.jpg?w=640',
      title: 'Test Podcast Episode 1',
      show_id: 'feed-podcast-1',
      show_title: 'Example Podcast Feed',
      show_topic_slug: topic.slug,
      show_topic_type: topic.topic_type,
      embed_metadata: null,
      meta_tags: null,
      embed_oembed_url: null,
      embed_oembed_resolved_at: null,
    },
  },
}
