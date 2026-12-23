import { POST_URL_CAPACITY_SCENARIOS } from './post-related-url-capacity-scenario-ids.mts'
import { runCopyrightAcceptedPageScenarios } from './run-scenarios/copyright-accepted-pages.mts'
import { runSitemapPageScenarios } from './run-scenarios/sitemap-pages.mts'
import { runStoryProjectionWorkScenarios } from './run-scenarios/story-projection-work.mts'
import { runImageQuarantineScenarios } from './run-scenarios/image-quarantine.mts'
import { runBloomReconciliationScenarios } from './run-scenarios/bloom-reconciliation.mts'
import { runJobBackfillPageScenarios } from './run-scenarios/job-backfill-pages.mts'
import { runAccountExportVotePageScenarios } from './run-scenarios/account-export-vote-pages.mts'
import { runEmbeddingImagePageScenarios } from './run-scenarios/embedding-image-pages.mts'
import { runMaterializedViewRefreshScenarios } from './run-scenarios/materialized-view-refreshes.mts'
import { runIngestionRawPageScenarios } from './run-scenarios/ingestion-raw-pages.mts'
import { runHostnameBlocklistScenario } from './run-scenarios/hostname-blocklist.mts'
import { runHostnameCrawlSweepScenarios } from './run-scenarios/hostname-crawl-sweeps.mts'
import { runCrawlerBoilerplateScenario } from './run-scenarios/crawler-boilerplate.mts'

export const INGESTION_CRAWL_RUNNERS: readonly (() => Promise<unknown>)[] = [
  runCopyrightAcceptedPageScenarios,
  runSitemapPageScenarios,
  runImageQuarantineScenarios,
  runBloomReconciliationScenarios,
  runMaterializedViewRefreshScenarios,
  runIngestionRawPageScenarios,
  runHostnameBlocklistScenario,
  runHostnameCrawlSweepScenarios,
  runCrawlerBoilerplateScenario,
]

export const INGESTION_FIXTURES = [
  {
    name: 'story-projection',
    run: runStoryProjectionWorkScenarios,
    expected: [
      ...POST_URL_CAPACITY_SCENARIOS,
      'story-projection-global-claim',
      'story-projection-stale-receipts-at-cap',
    ],
  },
  // Its URL, crawls and users would stay in the shared seed. One extra URL was enough to flip the
  // hostname anti join of the later feed story expansion to a sequential scan of urls.
  {
    name: 'job-backfill-pages',
    run: runJobBackfillPageScenarios,
    expected: [
      'crawl-embed-backfill-page',
      'language-detection-posts-page',
      'language-detection-rss-feed-items-page',
      'language-detection-crawls-page',
      'language-detection-communities-page',
      'language-detection-users-page',
      'language-detection-topics-page',
      'entity-reconciliation-page-resumed',
    ],
  },
  // Its voter's ballots would stay in the shared seed.
  {
    name: 'account-export-vote-pages',
    run: runAccountExportVotePageScenarios,
    expected: ['account-export-entity-votes-page-resumed'],
  },
  // Its pending images would stay in the shared seed.
  {
    name: 'embedding-image-pages',
    run: runEmbeddingImagePageScenarios,
    expected: ['pending-embedding-images-page-resumed', 'pending-embedding-images-replay-page'],
  },
] as const
