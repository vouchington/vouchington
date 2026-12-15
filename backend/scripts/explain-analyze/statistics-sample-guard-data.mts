import type { ExplainShard } from './explain-shards.mts'

// These tables exceed the ANALYZE sample (300 × default_statistics_target rows). Each has
// a gated query whose result or atomicity depends on the work described beside its entry.
// Before adding a table, measure the query in both plan modes and document why a bounded
// index read cannot preserve its contract. Record the largest table size from a full run
// rounded up to the next 1,000 and update SAMPLE_CONTRIBUTORS below.
// The guard flags missing entries and growth over 10%. A full run also flags stale entries.
export const OVERSIZED_GATED_TABLES = {
  // releaseModerationTransparencyDays needs exact daily counts and latest event times per cohort.
  agent_moderations: 56000,
  // getCommunityAiCostTotals sums every eligible call before ranking communities by lifetime cost.
  ai_usage_records: 51000,
  // listBlueskyFollowReceiptsForFollower skips deleted followees until it fills the page.
  bluesky_follow_records: 315000,
  // buildMemberRosterWalk skips deleted or hidden members to fill a visible roster page.
  community_members: 45000,
  // searchRecoverableCopyrightDeliveryIntentIds skips erased intakes before filling a page.
  copyright_notice_email_intakes: 82000,
  // listAcceptedCopyrightNotices skips accepted notices without targets until the page is full.
  copyright_notices: 48000,
  // deleteAppealResolutionRunBatch skips referenced runs to avoid signaling completion early.
  moderation_appeal_resolution_runs: 104000,
  // getModerationReportCursorSortKeys needs the exact same-status report count for the target to
  // detect stale cursors.
  moderation_reports: 47000,
  // topicCountLaterals skips ineligible reviews until it finds one eligible review beyond the count
  // cap or exhausts the ratings.
  post_review_topic_ratings: 37000,
  // mv_top_hashtags needs every source in the window for distinct item and contributor counts and
  // the most frequent spelling.
  post_topic_alias_sources: 63000,
  // mv_platform_stats counts all public posts across partitions for exact post, review and
  // experience totals.
  posts: 137000,
  // mv_trending_topics counts every live positive tag in each rolling window.
  relation__post__category__topic: 71000,
  // getPostIdsByUrlIds checks post and root visibility before filling each URL’s page.
  relation__post__related__url: 78000,
  // buildRssFeedItemSourceMuteFilter may need a publisher lookup for every source if only the last
  // is unmuted.
  relation__topic__publisher_type__topic: 201000,
  // mv_trending_rss_feeds scores every active follow created in each rolling window.
  relation__user__follow__rss_feed: 34000,
  // mv_community_search_counts counts every active proxy follow for community ranking.
  relation__user__proxy_follow__community: 41000,
  // mv_top_hashtags needs all mapped RSS categories in the window to count items and choose the
  // most frequent spelling.
  rss_feed_item_categories: 58000,
  // mv_trending_rss_feeds credits each live item to every feed that carried it.
  rss_feed_item_sources: 80000,
  // mv_trending_rss_feeds includes every live item published in each rolling window.
  rss_feed_items: 92000,
  // mv_platform_stats counts every undeleted, unmerged topic.
  topics: 53000,
  // buildSearchUrlHostnamesQueryBody skips nonmatches to fill ordered substring pages.
  url_hostnames: 538000,
  // flattenCanonicalChain must move every incoming alias atomically before changing the root to
  // avoid indirect chains.
  urls: 73000,
}

// Union of sample_overflow_rows keys from both captures of each shard in a full run.
// Refresh these sets when gated reads or shard assignments change.
export const SAMPLE_CONTRIBUTORS: Readonly<
  Record<keyof typeof OVERSIZED_GATED_TABLES, readonly [ExplainShard, ...ExplainShard[]]>
> = {
  agent_moderations: ['copyright-recovery', 'posts-moderation'],
  ai_usage_records: ['topics-retention'],
  bluesky_follow_records: ['posts-moderation'],
  community_members: [
    'feeds-search',
    'notifications-memberships',
    'posts-moderation',
    'topics-retention',
  ],
  copyright_notice_email_intakes: ['topics-retention'],
  copyright_notices: ['copyright-recovery'],
  moderation_appeal_resolution_runs: ['feeds-search'],
  moderation_reports: ['notifications-memberships'],
  post_review_topic_ratings: ['topics-retention'],
  post_topic_alias_sources: ['topics-retention'],
  posts: [
    'copyright-recovery',
    'embeddings-capacity',
    'feeds-search',
    'hn-scale',
    'notifications-memberships',
    'partition',
    'posts-moderation',
    'topics-retention',
  ],
  relation__post__category__topic: [
    'copyright-recovery',
    'embeddings-capacity',
    'feeds-search',
    'posts-moderation',
    'topics-retention',
  ],
  relation__post__related__url: ['feeds-search'],
  relation__topic__publisher_type__topic: ['embeddings-capacity', 'notifications-memberships'],
  relation__user__follow__rss_feed: ['feeds-search'],
  relation__user__proxy_follow__community: ['feeds-search'],
  rss_feed_item_categories: ['topics-retention'],
  rss_feed_item_sources: [
    'embeddings-capacity',
    'feeds-search',
    'notifications-memberships',
    'posts-moderation',
    'topics-retention',
  ],
  rss_feed_items: [
    'copyright-recovery',
    'embeddings-capacity',
    'feeds-search',
    'notifications-memberships',
    'posts-moderation',
    'topics-retention',
  ],
  topics: [
    'copyright-recovery',
    'embeddings-capacity',
    'feeds-search',
    'notifications-memberships',
    'posts-moderation',
    'topics-retention',
  ],
  url_hostnames: ['embeddings-capacity', 'notifications-memberships'],
  urls: ['feeds-search', 'topics-retention'],
}
