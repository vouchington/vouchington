export type TopicMergeBookmarkTableName =
  | 'relation__community__mute__topic'
  | 'relation__post__mentioned__topic'
  | 'relation__topic__mentioned__post'
  | 'relation__topic__parent__topic'
  | 'relation__user__block__topic'
  | 'relation__user__dismiss_recommendation__topic'
  | 'relation__user__follow__topic'
  | 'relation__user__mute__topic'
  | 'relation__user__subscribe_posts__topic'
  | 'relation__user__subscribe_rss_feed_items__topic'

export type TopicMergeReferenceTableName =
  | 'card_topics'
  | 'individual_cards'
  | 'post_topic_recommendations'
  | 'referral_program_topics'
  | 'rewards_program_topics'
  | 'rss_feed_categories'
  | 'rss_feed_item_categories'
  | 'rss_feeds'
  | 'url_hostnames'
  | 'user_landing_page_items'
  | 'topics'
  | 'hostname_crawler_configurations'
  | 'individual_rewards_program_statuses'
  | 'spending_entries'
  | 'retailer_countries'
  | 'referral_program_topic_link_validation_rule_sets'
  | 'user_referral_program_links'
  | 'individual_rewards_program_point_valuations'
  | 'rewards_program_status_topics'
  | 'post_experience_topics'
  | 'post_explicit_topic_categories'
  | 'post_review_topic_ratings'
  | 'community_list_topics'
  | 'curated_aside_items'
  | 'topic_claims'
  | 'topic_votes'
  | TopicMergeBookmarkTableName

/** Identifiers and expressions come only from the reviewed merge inventory below. */
export type MergeReferenceTable<
  Table extends TopicMergeReferenceTableName = TopicMergeReferenceTableName,
> = {
  table: Table
  columns: readonly string[]
  collisionKey?: readonly string[]
  live?: string
  preferVerified?: boolean
}
