import { HACKER_NEWS_WORK_SCENARIO_IDS } from './hacker-news-work-scenario-ids.mts'
import { PUBLICATION_SCOPE_SCENARIO_IDS } from './publication-scope-scenario-ids.mts'
import { NOTIFICATION_VISIBILITY_SCENARIO_IDS } from './notification-visibility-scenario-ids.mts'

export const PUBLICATION_TOPICS_SCENARIO_IDS: readonly string[] = [
  'topic-alias-category-dirty-page',
  'topic-alias-raw-rss_item_categories',
  'topic-alias-raw-rss_item_text_categories',
  'topic-alias-raw-rss_feed_text_categories',
  'topic-alias-feed-category-fan-in',
  'topic-alias-item-category-fan-in',
  'topic-alias-unlinked-category-fan-in',
  'topic-text-item-category-page-at-cap',
  'topic-text-feed-category-page-at-cap',
  ...HACKER_NEWS_WORK_SCENARIO_IDS,
  ...PUBLICATION_SCOPE_SCENARIO_IDS,
  ...NOTIFICATION_VISIBILITY_SCENARIO_IDS,
  'topic-rating-stats-large',
  'topic-relation-previews-anonymous',
  'topic-relation-previews-signed-in',
  'topic-viewer-counts-dense',
  'topic-viewer-counts-many-aliases',
  'hacker-news-post-card-sidecars-at-cap',
  'hacker-news-rss-card-sidecars-at-cap',
]
