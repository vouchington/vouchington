import { runRssUnmappedCategoryCapacityScenario } from './run-scenarios/rss-unmapped-category-capacity.mts'
import { runRssLatestCrawlCapacityScenario } from './run-scenarios/rss-latest-crawl-capacity.mts'
import { runRssHackerNewsFlagPagesCapacity } from './run-scenarios/rss-hacker-news-flag-pages-capacity.mts'
import { runRssFeedCollectionHydrationCapacity } from './run-scenarios/rss-feed-collection-hydration-capacity.mts'
import { runRssItemFeedHydrationCapacityScenario } from './run-scenarios/rss-item-feed-hydration-capacity.mts'
import { runRssStorySearchCapacityScenarios } from './run-scenarios/rss-story-search-capacity.mts'
import { runTopicMergeParentCapacityScenario } from './run-scenarios/topic-merge-parent-capacity.mts'
import { runTopicMergePreflightCapacityScenarios } from './run-scenarios/topic-merge-preflight-capacity.mts'
import { runNotificationPushRecoveryCapacityScenario } from './run-scenarios/notification-push-recovery-capacity.mts'
import { runWebPushSubscriptionCapacityScenario } from './run-scenarios/web-push-subscription-capacity.mts'
import { runNotificationRssHydrationCapacity } from './run-scenarios/notification-rss-hydration-capacity.mts'
import { runRssMappedTopicCapacity } from './run-scenarios/rss-mapped-topic-capacity.mts'
import { runTopicMergeAliasCapacityScenarios } from './run-scenarios/topic-merge-alias-capacity.mts'
import { runRssHardDeleteCrawlCapacityScenario } from './run-scenarios/rss-hard-delete-crawl-capacity.mts'
import { runRssItemFilterAndSourcePageScenarios } from './run-scenarios/rss-write-capacity.mts'
import { runSparseTopHashtagScenario } from './run-scenarios/top-hashtag-sparse-substring.mts'

// The parent walk needs an all-visible heap. The alias worker commits a checkpoint
// before a separate connection checks that the source cannot be reattached.
export const CAPACITY_FIXTURES = [
  {
    name: 'topic-merge-parent',
    run: runTopicMergeParentCapacityScenario,
    expected: ['topic-merge-parent-preflight-at-cap'],
  },
  {
    name: 'topic-merge-alias',
    run: runTopicMergeAliasCapacityScenarios,
    expected: [
      'topic-merge-alias-move-at-cap',
      'topic-merge-alias-repoint-unlinks-at-cap',
      'topic-merge-alias-snapshot-tail-at-cap',
      'topic-merge-alias-move-tail-at-cap',
    ],
  },
  {
    name: 'topic-merge-preflight',
    run: runTopicMergePreflightCapacityScenarios,
    expected: [
      'topic-merge-compatibility-preflight-at-cap',
      'topic-merge-priority-preflight-at-cap',
    ],
  },
] as const

export const CAPACITY_AUDIT_RUNNERS = [
  runRssUnmappedCategoryCapacityScenario,
  runRssLatestCrawlCapacityScenario,
  runRssHackerNewsFlagPagesCapacity,
  runRssFeedCollectionHydrationCapacity,
  runRssItemFeedHydrationCapacityScenario,
  runRssStorySearchCapacityScenarios,
  runNotificationPushRecoveryCapacityScenario,
  runWebPushSubscriptionCapacityScenario,
  runNotificationRssHydrationCapacity,
  runRssMappedTopicCapacity,
  // These fixtures write rss_feeds, so run them after the existing hydration captures.
  runRssHardDeleteCrawlCapacityScenario,
  runRssItemFilterAndSourcePageScenarios,
  runSparseTopHashtagScenario,
  {
    name: 'topic-merge-preflight',
    run: runTopicMergePreflightCapacityScenarios,
    expected: [
      'topic-merge-compatibility-preflight-at-cap',
      'topic-merge-priority-preflight-at-cap',
    ],
  },
] as const
