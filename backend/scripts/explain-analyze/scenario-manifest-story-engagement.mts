import { DELEGATED_WRITE_SCENARIO_IDS } from './delegated-write-scenario-ids.mts'
import { BLUESKY_FOLLOWER_SCENARIO_IDS } from './bluesky-follower-scenario-ids.mts'

export const STORY_ENGAGEMENT_SCENARIO_IDS: readonly string[] = [
  ...DELEGATED_WRITE_SCENARIO_IDS,
  'membership-grant-expiry-candidates',
  'membership-pause-collection-due',
  'engagement-follow-topics',
  'engagement-post-referral-link',
  'engagement-follow-news-sources',
  'bluesky-followee-receipts-page',
  'bluesky-followee-receipts-continuation',
  ...BLUESKY_FOLLOWER_SCENARIO_IDS,
  'feed-shared-by-users-batch-at-cap',
  'rss-item-elections-batch-at-cap',
  'topic-redirect-batch',
  'posts-with-roots-batch',
  'delegated-post-access-batch',
  'review-succession-candidates',
  'remote-follower-inbox-late-cursor',
  'rss-item-embeds-at-feed-cap',
  'rss-source-page-embeds',
  'rss-stories-by-id-batch-at-cap',
  'rss-visible-story-posts-batch-at-cap',
  'story-search-best',
  'story-search-hot',
  'story-search-new',
]
