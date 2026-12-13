import { runTopicRelationPreviews } from './run-scenarios/topic-relation-previews.mts'
import { runNotificationVisibilityScenarios } from './run-scenarios/notification-visibility.mts'
import { runPublicationScopePageScenarios } from './run-scenarios/publication-scope-pages.mts'
import { NOTIFICATION_VISIBILITY_SCENARIO_IDS } from './notification-visibility-scenario-ids.mts'
import { PUBLICATION_SCOPE_SCENARIO_IDS } from './publication-scope-scenario-ids.mts'
import { runDenseTopicViewerCountsScenario } from './run-scenarios/topic-viewer-counts-dense.mts'
import { runManyAliasTopicViewerCountsScenario } from './run-scenarios/topic-viewer-counts-many-aliases.mts'
import { runLargeTopicRatingStatsScenario } from './run-scenarios/topic-rating-stats-large.mts'
import { runTopicAliasCategoryWorkScenarios } from './run-scenarios/topic-alias-category-work.mts'
import { runTopicTextCategoryPageScenarios } from './run-scenarios/topic-text-category-pages.mts'
import { runHackerNewsFilterScenarios } from './run-scenarios/hacker-news-filter.mts'
import { runHackerNewsCardSidecarScenarios } from './run-scenarios/hacker-news-card-sidecars.mts'

export const PUBLICATION_TOPICS_RUNNERS: readonly (() => Promise<unknown>)[] = [
  runTopicRelationPreviews,
  runDenseTopicViewerCountsScenario,
  runManyAliasTopicViewerCountsScenario,
  runLargeTopicRatingStatsScenario,
  runTopicAliasCategoryWorkScenarios,
  runTopicTextCategoryPageScenarios,
  runHackerNewsFilterScenarios,
  runHackerNewsCardSidecarScenarios,
]

export const PUBLICATION_FIXTURES = [
  {
    name: 'notification-visibility',
    run: runNotificationVisibilityScenarios,
    expected: NOTIFICATION_VISIBILITY_SCENARIO_IDS,
  },
  {
    name: 'publication-scope',
    run: runPublicationScopePageScenarios,
    expected: PUBLICATION_SCOPE_SCENARIO_IDS,
  },
] as const
