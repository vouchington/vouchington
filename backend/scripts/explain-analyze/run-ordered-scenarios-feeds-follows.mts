import { runSignedOutRssText } from './run-scenarios/signed-out-search.mts'
import { TOP_URL_RANKING_SCENARIO_IDS } from './top-url-ranking-scenario-ids.mts'
import { runTopUrlRankingScenarios } from './run-scenarios/top-url-ranking.mts'
import { runFeedAndMetricScenarios } from './run-scenarios/feed-and-metrics.mts'
import { runTopicTextSearchCapacityScenario } from './run-scenarios/topic-search-text-capacity.mts'
import { runSemanticTopicSearchScenario } from './run-scenarios/semantic-topic-search.mts'
import { runToolsSemanticTopicSearchScenario } from './run-scenarios/tools-semantic-topic-search.mts'
import { runModerationRerunOutcomeScenarios } from './run-scenarios/moderation-rerun-outcomes.mts'
import { runHeavyFollowScenarios } from './run-scenarios/heavy-follows.mts'
import { runPostFeedShareScenarios } from './run-scenarios/post-feed-shares.mts'
import { runPostFeedJoinedCommunityScenarios } from './run-scenarios/post-feed-joined-communities.mts'
import { runStoryMemberPageScenarios } from './run-scenarios/story-member-pages.mts'
import { runStoryByIdScenario } from './run-scenarios/story-by-id.mts'

export const FEEDS_FOLLOWS_RUNNERS: readonly (() => Promise<unknown>)[] = [
  runFeedAndMetricScenarios,
  runSignedOutRssText,
  runTopicTextSearchCapacityScenario,
  runSemanticTopicSearchScenario,
  runToolsSemanticTopicSearchScenario,
  runModerationRerunOutcomeScenarios,
  runHeavyFollowScenarios,
  runPostFeedShareScenarios,
  runPostFeedJoinedCommunityScenarios,
  runStoryMemberPageScenarios,
  runStoryByIdScenario,
]

export const FEED_FIXTURES = [
  {
    name: 'top-url-ranking',
    run: runTopUrlRankingScenarios,
    expected: TOP_URL_RANKING_SCENARIO_IDS,
  },
] as const
