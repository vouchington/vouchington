import { embeddedFeedTopic, feedCategoryTopic, feedUrl } from './feed-projection.mts'
import { nativeUrl } from './native-domain-url-data.mts'

export const timestamp = '2026-01-01T00:00:00Z'

export const pageInfo = { has_next_page: false, start_cursor: null, end_cursor: null }

export const user = {
  __entity_type: 'user',
  account_type: null,
  id: 'user-1',
  username: 'testuser',
  roles: [],
  name: 'Test User',
  profile_image_id: null,
  created_at: timestamp,
  updated_at: timestamp,
}

export const topic = {
  __entity_type: 'topic',
  id: 'topic-1',
  name: 'Test Topic',
  slug: 'test-topic',
  markdown: '',
  aliases: [],
  topic_type: 'topic',
  is_noindexed: false,
  should_allow_reviews: true,
  created_at: timestamp,
  hostname_id: null,
  hostname: null,
  homepage_url_id: null,
  logo_image_id: null,
  hero_image_id: null,
  rewards_program_id: null,
  referral_program_id: null,
  referral_program_slug: null,
  lingua_rs_detected_language: null,
  created_by: {
    __entity_type: 'user',
    account_type: null,
    id: user.id,
    username: user.username,
    roles: [],
  },
  updated_by: {
    __entity_type: 'user',
    account_type: null,
    id: user.id,
    username: user.username,
    roles: [],
  },
}

export const community = {
  __entity_type: 'community',
  id: 'community-1',
  name: 'Test Community',
  slug: 'test-community',
  markdown: '',
  visibility: 'public',
  member_roster_visibility: 'public',
  list_type: null,
  member_invites_allowed_at: null,
  post_approval_required_at: null,
  should_allow_review_posts: false,
  should_allow_experience_posts: false,
  trusted_at: null,
  profile_image_id: null,
  banner_image_id: null,
  created_by_id: user.id,
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: null,
  deleted_by_id: null,
  archived_at: null,
  archived_by_id: null,
  default_language: null,
  lingua_rs_detected_language: null,
  rules_markdown: null,
}

export const communityMetrics = {
  __entity_type: 'community_metrics',
  id: community.id,
  member_count: 0,
  post_count: 0,
  list_item_count: 0,
  proxy_follow_count: 0,
  proxy_mute_count: 0,
  virtual_subscription_count: 0,
}

export const rssFeed = {
  __entity_type: 'rss_feed',
  id: 'feed-1',
  title: 'Example Feed',
  is_enabled: true,
  is_discoverable: true,
  last_fetched_at: timestamp,
  feed_type: 'article',
  publisher_type: {
    id: 'publisher-type-blog',
    name: 'Blog',
    slug: 'blog',
    topic_type: 'publisher_type',
  },
  podcast_show: null,
  etag: null,
  home_page_url: null,
  last_modified_at: null,
  hostname: null,
  rss_feed_url: feedUrl,
  categories: [],
  topic: embeddedFeedTopic(topic),
}

export const rssFeedItem = {
  __entity_type: 'rss_feed_item',
  id: 'item-1',
  guid: 'guid-1',
  published_at: timestamp,
  media_type: 'video',
  lingua_rs_detected_language: null,
  data: {
    link: 'https://example.com/article',
    guid: 'guid-1',
    title: 'Test Article',
    description: 'A short snippet',
  },
  url: {
    ...nativeUrl,
    pathname: '/article',
    url: 'https://example.com/article',
  },
  rss_feed: rssFeed,
  rss_feed_sources: [],
  categories: [
    {
      id: 'category-1',
      category_text: '#Travel',
      topic: feedCategoryTopic(topic),
      hashtag: {
        id: '00000000-0000-7000-8000-000000000101',
        key: 'travel',
        display_token: '#Travel',
        topic_id: 'topic-1',
      },
      votes_score_net: 3,
    },
  ],
}

// Base web/backend response shape. Swift fixtures adapt this into the Swift
// client Post DTO in swift-data.mts.
export const post = {
  __entity_type: 'post',
  id: 'p1',
  post_type: 'link',
  title: 'Fixture post',
  markdown: null,
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: null,
  deleted_by_id: null,
  community_id: community.id,
  locked_at: null,
  locked_by_id: null,
  archived_at: null,
  archived_by_id: null,
  clearance_reason: null,
  clearance_updated_at: null,
  post_hashtags: [
    {
      id: '00000000-0000-7000-8000-000000000102',
      key: 'travel',
      display_token: '#Travel',
      topic_id: 'topic-1',
    },
  ],
  post_explicit_categories: [
    { type: 'topic', topic_id: 'topic-1', topic_name: 'Travel' },
    { type: 'hashtag', hashtag: '#Travel' },
  ],
  updated_by_id: null,
}

export const notification = {
  __entity_type: 'notification',
  id: 'n1',
  notification_type: 'post_reply',
  read_at: null,
  created_at: timestamp,
  post_id: post.id,
}
