import { runPublicListSearchScenario } from './run-scenarios/public-list-search.mts'
import { runUserListCapacityScenario } from './run-scenarios/user-list-capacity.mts'
import {
  runTopicAliasCapacityScenario,
  runTopicHostnameCapacityScenario,
} from './run-scenarios/topic-identity-capacity.mts'
import { runTopHashtagCapacityScenario } from './run-scenarios/top-hashtag-capacity.mts'
import { runTopicChildCapacityScenario } from './run-scenarios/topic-child-capacity.mts'
import { runTopicHierarchyEdgesScenario } from './run-scenarios/topic-hierarchy-edges.mts'
import { seedCategoryProjectionFeedHistory } from './seed-data/category-projection.mts'
import { runUrlEmbedCapacityScenario } from './run-scenarios/url-embed-capacity.mts'
import {
  runReviewRatingWriteCapacity,
  runExperienceTopicInsertCapacity,
  runExperienceTopicReplaceCapacity,
} from './run-scenarios/post-topic-write-capacity.mts'
import { runCommunityActiveRestrictionCapacity } from './run-scenarios/community-active-restrictions-at-cap.mts'
import { runCommunityAutoTaggerCatalogCapacity } from './run-scenarios/community-auto-tagger-catalog-capacity.mts'
import { runCommunityUrlFeedListCapacity } from './run-scenarios/community-url-feed-list-capacity.mts'
import { runModerationReportOrderCursorCapacity } from './run-scenarios/moderation-report-order-cursor-capacity.mts'
import { runRssIngestExistingItemsCapacity } from './run-scenarios/rss-ingest-existing-items-capacity.mts'

export const AFTER_TOPICS_RUNNERS: readonly (() => Promise<unknown>)[] = [
  runUserListCapacityScenario,
  runPublicListSearchScenario,
  runTopicAliasCapacityScenario,
  runTopicHostnameCapacityScenario,
  runTopHashtagCapacityScenario,
  runTopicChildCapacityScenario,
  runTopicHierarchyEdgesScenario,
  runCommunityActiveRestrictionCapacity,
  runCommunityAutoTaggerCatalogCapacity,
  runCommunityUrlFeedListCapacity,
  runModerationReportOrderCursorCapacity,
  // URL embed capacity checks the latest item on the first feed URL, seeded by category projection.
  seedCategoryProjectionFeedHistory,
  runUrlEmbedCapacityScenario,
  runReviewRatingWriteCapacity,
  runExperienceTopicInsertCapacity,
  runExperienceTopicReplaceCapacity,
  // The ingest fixture updates item statistics. Run it after the publisher and URL embed plans.
  runRssIngestExistingItemsCapacity,
]
