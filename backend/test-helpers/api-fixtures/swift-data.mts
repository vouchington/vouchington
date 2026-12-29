import { community, post, rssFeed, rssFeedItem, topic, user, notification } from './data.mts'
import { swiftRssFeedItemElection } from './election-data.mts'
import { rssFeedItemsFeedBody } from './rss-feed-items-data.mts'
import { completeNativePost } from './native-post-data.mts'

export const swiftPost = completeNativePost({
  id: post.id,
  slug: 'fixture-post',
  title: post.title,
  community_id: community.id,
  clearance_status: 'approved',
})

export const swiftNotification = {
  __entity_type: 'notification',
  id: notification.id,
  user_id: user.id,
  entity_type: 'post',
  kind: 'post_new',
  params: {},
  post_id: post.id,
  top_post_id: null,
  rss_feed_item_id: null,
  actor_user_id: user.id,
  sent_by_id: null,
  moderation_report_id: null,
  review_dispute_id: null,
  user_warning_id: null,
  moderation_appeal_id: null,
  copyright_notice_id: null,
  copyright_notice_delivery_work_item_id: null,
  community_application_id: null,
  conversation_id: null,
  community_id: null,
  household_id: null,
  event_key: null,
  target_path: `/discussion/${swiftPost.slug}`,
  target_entity: null,
  target_intent: null,
  read_at: null,
  pushed_at: null,
  created_at: notification.created_at,
  updated_at: notification.created_at,
}

export const friendUser = {
  __entity_type: 'user',
  account_type: null,
  id: 'friend-1',
  username: 'friend',
  display_account: { name: 'Friendly User' },
  roles: [],
  profile_image_id: '00000000-0000-7000-8000-000000000201',
  profile_image_placement: {
    placement_id: '00000000-0000-7000-8000-000000000301',
    placement_revision: 2,
    image_id: '00000000-0000-7000-8000-000000000201',
  },
  markdown: null,
}

export const swiftRssFeedSource = {
  __entity_type: rssFeed.__entity_type,
  id: rssFeed.id,
  title: rssFeed.title,
  is_enabled: rssFeed.is_enabled,
  is_discoverable: rssFeed.is_discoverable,
  etag: null,
  last_modified_at: null,
  last_fetched_at: rssFeed.last_fetched_at,
  feed_type: rssFeed.feed_type,
  publisher_type: rssFeed.publisher_type,
  rss_feed_url: rssFeed.rss_feed_url,
  home_page_url: null,
  hostname: null,
  topic: {
    ...topic,
    created_by: { ...topic.created_by, __entity_type: 'user', account_type: null },
    updated_by: { ...topic.updated_by, __entity_type: 'user', account_type: null },
  },
  podcast_show: null,
}

export const swiftRssFeedItemsFeedBody = {
  ...rssFeedItemsFeedBody,
  rss_feed_items: {
    ...rssFeedItemsFeedBody.rss_feed_items,
    [rssFeedItem.id]: {
      ...rssFeedItem,
      data: {
        ...rssFeedItem.data,
        enclosure_url: 'https://example.com/video.mp4',
        enclosure_type: 'video/mp4',
        media_type: 'video',
      },
    },
  },
  rss_feed_item_embeds: {},
  rss_feed_item_elections: { [rssFeedItem.id]: swiftRssFeedItemElection },
}
