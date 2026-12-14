import type { ExplainShard } from './explain-shards.mts'

// Tables whose gated reads are over the ANALYZE sample (300 x default_statistics_target rows)
// today, with the largest row count a full local run measured, rounded up to the next 1,000.
// This is a stopgap: make each gated query bounded, then remove its table here. The guard reports
// a table missing from this list and a table that grows more than 10% past its entry, and
// `explain:analyze` reports an entry no gated read exceeds the sample with any more.
export const OVERSIZED_GATED_TABLES = {
  agent_moderations: 56000,
  ai_usage_records: 51000,
  bluesky_follow_records: 315000,
  community_members: 45000,
  copyright_notice_email_intakes: 82000,
  copyright_notice_email_intake_recommendation_identities: 66000,
  copyright_notices: 48000,
  images: 188000,
  moderation_appeal_resolution_runs: 104000,
  moderation_report_judgement_runs: 104000,
  moderation_reports: 47000,
  post_review_topic_ratings: 37000,
  post_topic_alias_sources: 63000,
  posts: 137000,
  relation__post__category__topic: 71000,
  relation__post__related__url: 78000,
  relation__remote_actor__follow__user: 101000,
  relation__topic__publisher_type__topic: 201000,
  relation__user__follow__rss_feed: 34000,
  relation__user__proxy_follow__community: 41000,
  remote_actors: 100000,
  rss_feed_item_categories: 58000,
  rss_feed_item_sources: 80000,
  rss_feed_items: 92000,
  topics: 53000,
  url_crawl_states: 35000,
  url_hostnames: 538000,
  urls: 73000,
  user_sessions: 112000,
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
  copyright_notice_email_intake_recommendation_identities: ['topics-retention'],
  copyright_notices: ['copyright-recovery'],
  images: ['copyright-recovery', 'feeds-search', 'notifications-memberships', 'posts-moderation'],
  moderation_appeal_resolution_runs: ['feeds-search'],
  moderation_report_judgement_runs: ['feeds-search'],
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
  relation__remote_actor__follow__user: ['feeds-search'],
  relation__topic__publisher_type__topic: ['embeddings-capacity', 'notifications-memberships'],
  relation__user__follow__rss_feed: ['feeds-search'],
  relation__user__proxy_follow__community: ['feeds-search'],
  remote_actors: ['feeds-search'],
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
  url_crawl_states: ['feeds-search'],
  url_hostnames: ['embeddings-capacity', 'notifications-memberships'],
  urls: ['feeds-search', 'topics-retention'],
  user_sessions: ['feeds-search', 'notifications-memberships'],
}
