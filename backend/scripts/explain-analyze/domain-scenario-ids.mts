import type { ExplainDomain } from './explain-shards.mts'
import { INGESTION_CRAWL_SCENARIO_IDS } from './scenario-manifest-ingestion-crawl.mts'
import { FEEDS_FOLLOWS_SCENARIO_IDS } from './scenario-manifest-feeds-follows.mts'
import { SEARCH_ENTITIES_SCENARIO_IDS } from './scenario-manifest-search-entities.mts'
import { IMPORTS_RETENTION_SCENARIO_IDS } from './scenario-manifest-imports-retention.mts'
import { AFTER_COMMUNITIES_SCENARIO_IDS } from './scenario-manifest-after-communities.mts'
import { MODERATION_SCENARIO_IDS } from './scenario-manifest-moderation.mts'
import { READ_PATHS_SCENARIO_IDS } from './scenario-manifest-read-paths.mts'
import { STORY_ENGAGEMENT_SCENARIO_IDS } from './scenario-manifest-story-engagement.mts'
import { MEDIA_DELIVERY_SCENARIO_IDS } from './scenario-manifest-media-delivery.mts'
import { AFTER_ACCOUNTS_RSS_SCENARIO_IDS } from './scenario-manifest-after-accounts-rss.mts'
import { COPYRIGHT_CASES_SCENARIO_IDS } from './scenario-manifest-copyright-cases.mts'
import { UPLOADS_REPORTS_SCENARIO_IDS } from './scenario-manifest-uploads-reports.mts'
import { RECOVERY_SCENARIO_IDS } from './scenario-manifest-recovery.mts'
import { PUBLICATION_TOPICS_SCENARIO_IDS } from './scenario-manifest-publication-topics.mts'
import { RETENTION_RECOVERY_SCENARIO_IDS } from './scenario-manifest-retention-recovery.mts'
import { AFTER_RETENTION_SCENARIO_IDS } from './scenario-manifest-after-retention.mts'
import { AFTER_NOTIFICATIONS_SCENARIO_IDS } from './scenario-manifest-after-notifications.mts'
import { ROUND_TRIPS_SCENARIO_IDS } from './scenario-manifest-round-trips.mts'
import { RSS_NOTIFICATIONS_SCENARIO_IDS } from './scenario-manifest-rss-notifications.mts'
import { AFTER_MEMBERSHIPS_SCENARIO_IDS } from './scenario-manifest-after-memberships.mts'
import { AFTER_TOPICS_SCENARIO_IDS } from './scenario-manifest-after-topics.mts'
import { EMBEDDINGS_PAYMENTS_SCENARIO_IDS } from './scenario-manifest-embeddings-payments.mts'
import { CAPACITY_AUDIT_SCENARIO_IDS } from './scenario-manifest-capacity-audit.mts'

export const DOMAIN_SCENARIO_IDS: Readonly<Record<ExplainDomain, readonly string[]>> = {
  'ingestion-crawl': INGESTION_CRAWL_SCENARIO_IDS,
  'feeds-follows': FEEDS_FOLLOWS_SCENARIO_IDS,
  'search-entities': SEARCH_ENTITIES_SCENARIO_IDS,
  'imports-retention': IMPORTS_RETENTION_SCENARIO_IDS,
  'after-communities': AFTER_COMMUNITIES_SCENARIO_IDS,
  moderation: MODERATION_SCENARIO_IDS,
  'read-paths': READ_PATHS_SCENARIO_IDS,
  'story-engagement': STORY_ENGAGEMENT_SCENARIO_IDS,
  'media-delivery': MEDIA_DELIVERY_SCENARIO_IDS,
  'after-accounts-rss': AFTER_ACCOUNTS_RSS_SCENARIO_IDS,
  'copyright-cases': COPYRIGHT_CASES_SCENARIO_IDS,
  'uploads-reports': UPLOADS_REPORTS_SCENARIO_IDS,
  recovery: RECOVERY_SCENARIO_IDS,
  'publication-topics': PUBLICATION_TOPICS_SCENARIO_IDS,
  'retention-recovery': RETENTION_RECOVERY_SCENARIO_IDS,
  'after-retention': AFTER_RETENTION_SCENARIO_IDS,
  'after-notifications': AFTER_NOTIFICATIONS_SCENARIO_IDS,
  'round-trips': ROUND_TRIPS_SCENARIO_IDS,
  'rss-notifications': RSS_NOTIFICATIONS_SCENARIO_IDS,
  'after-memberships': AFTER_MEMBERSHIPS_SCENARIO_IDS,
  'after-topics': AFTER_TOPICS_SCENARIO_IDS,
  'embeddings-payments': EMBEDDINGS_PAYMENTS_SCENARIO_IDS,
  'capacity-audit': CAPACITY_AUDIT_SCENARIO_IDS,
}
