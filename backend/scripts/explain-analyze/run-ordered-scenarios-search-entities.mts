import { runSignedOutSearch } from './run-scenarios/signed-out-search.mts'
import { runSearchAndFacetScenarios } from './run-scenarios/search-and-facets.mts'
import { runSpamSignalScenarios } from './run-scenarios/spam-signals.mts'
import { runOAuthClientVerificationScenarios } from './run-scenarios/oauth-client-verification.mts'
import { runFollowerDistributionScenarios } from './run-scenarios/follower-distributions.mts'
import { runEntityAndCommunityScenarios } from './run-scenarios/entities-and-communities.mts'
import { runQueryShapeNoOpScenarios } from './run-scenarios/query-shape-no-ops.mts'
import { runViewDrivenReadScenarios } from './run-scenarios/view-driven-reads.mts'

import { runCrawlerRefreshScenario } from './run-scenarios/crawler-refresh.mts'
import { runRemovalEligiblePageScenarios } from './run-scenarios/removal-eligible-pages.mts'

export const SEARCH_FIXTURES = [
  {
    name: 'crawler-refresh',
    run: runCrawlerRefreshScenario,
    expected: [
      'crawler-refresh-candidates',
      'crawler-refresh-backlog',
      'crawler-refresh-tier-filtered',
      'crawler-refresh-attempt-write',
      'crawler-refresh-success-write',
    ],
  },
  {
    name: 'removal-eligible-pages',
    run: runRemovalEligiblePageScenarios,
    expected: [
      'removal-events-deleted-prefix-community-first',
      'removal-events-deleted-prefix-community-later',
      'removal-events-deleted-prefix-combined-first',
      'removal-events-deleted-prefix-combined-later',
    ],
  },
] as const

export const SEARCH_ENTITIES_RUNNERS: readonly (() => Promise<unknown>)[] = [
  runSearchAndFacetScenarios,
  runSpamSignalScenarios,
  runOAuthClientVerificationScenarios,
  runFollowerDistributionScenarios,
  runEntityAndCommunityScenarios,
  runQueryShapeNoOpScenarios,
  runViewDrivenReadScenarios,
  runSignedOutSearch,
]
