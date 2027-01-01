// Regular-seed pairs from 48672162933, 48694339076 and nine later runs through
// 48914967768 (#7794). Round twice the peak rows per execution up to the next 5k.
// Only severe findings need a bound. Shared buffers remain independent (#7665).
export const PLAN_WORK_BOUNDS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'mv-platform-stats-refresh|0|mv-platform-stats-refresh:force_custom_plan|force_custom_plan': {
    'scanned:url_hostnames': 50_000,
  },
  'mv-platform-stats-refresh|0|mv-platform-stats-refresh:force_generic_plan|force_generic_plan': {
    'scanned:url_hostnames': 50_000,
  },
  'topic-search-best|0|buildTopicSearchQuery:force_custom_plan|force_custom_plan': {
    'sorted:topic_metrics': 85_000,
    'hashed:topic_metrics': 85_000,
    'sorted:topics': 85_000,
  },
  'topic-search-best|0|buildTopicSearchQuery:force_generic_plan|force_generic_plan': {
    'hashed:topic_metrics': 85_000,
  },
  'topic-search-text|0|buildTopicSearchQuery:force_custom_plan|force_custom_plan': {
    'sorted:topics': 85_000,
  },
  'engagement-follow-topics|0|getFollowTopicsRecipients:force_custom_plan|force_custom_plan': {
    'hashed:users': 55_000,
  },
  'engagement-follow-topics|0|getFollowTopicsRecipients:force_generic_plan|force_generic_plan': {
    'hashed:users': 55_000,
  },
  'engagement-post-referral-link|0|getPostReferralLinkRecipients:force_custom_plan|force_custom_plan':
    { 'hashed:users': 55_000 },
  'engagement-post-referral-link|0|getPostReferralLinkRecipients:force_generic_plan|force_generic_plan':
    { 'hashed:users': 55_000 },
  'engagement-follow-news-sources|0|getFollowNewsSourcesRecipients:force_custom_plan|force_custom_plan':
    { 'hashed:users': 55_000 },
  'engagement-follow-news-sources|0|getFollowNewsSourcesRecipients:force_generic_plan|force_generic_plan':
    { 'hashed:users': 55_000 },
  // 1,002 shares need their senders. Hashing all 25,101 seeded users reads 1,435 buffers; looking
  // each sender up by id, as the generic plan does, reads 3,006.
  'web-search-community|0|searchCommunityLinks:force_custom_plan|force_custom_plan': {
    'hashed:users': 55_000,
  },
  'web-search-community-text|0|searchCommunityLinks:force_custom_plan|force_custom_plan': {
    'hashed:users': 55_000,
  },
  'web-search-most-vouched|0|searchCommunityLinks:force_custom_plan|force_custom_plan': {
    'hashed:users': 55_000,
  },
  'ai-usage-totals-page|0|getCommunityAiCostTotals:force_custom_plan|force_custom_plan': {
    'hashed:ai_usage_records': 100_000,
  },
  'ai-usage-totals-page|0|getCommunityAiCostTotals:force_generic_plan|force_generic_plan': {
    'hashed:ai_usage_records': 100_000,
  },
  'community-pending-reports-cap-severity|0|listCommunityPendingModerationReports:force_custom_plan|force_custom_plan':
    { 'scanned:communities': 50_000 },
  'community-pending-reports-cap-severity|2|listCommunityPendingModerationReports:force_custom_plan|force_custom_plan':
    { 'scanned:communities': 50_000 },
  'community-pending-reports-cap-created_at_desc|0|listCommunityPendingModerationReports:force_custom_plan|force_custom_plan':
    { 'scanned:communities': 50_000 },
  'community-pending-reports-cap-created_at_desc|2|listCommunityPendingModerationReports:force_custom_plan|force_custom_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-asc-first|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-asc-after|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-asc-before|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-desc-first|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-desc-after|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-desc-before|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-hot|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-same-key-after|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-same-key-before|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
  'moderation-clusters-pending-hot-capped|0|listClusteredModerationReports:clusters:force_generic_plan|force_generic_plan':
    { 'scanned:communities': 50_000 },
}
