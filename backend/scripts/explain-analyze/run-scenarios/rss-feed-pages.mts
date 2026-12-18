import type { PrivateUser } from '@services/users/types'
import type { RssFeedItemFeedOptions, RssFeedItemFeedResponse } from '@services/feeds/types'
import { getRssFeedItemFeedIds } from '@services/feeds'
import { getRssFeedItemsWorkLimit } from '@services/rss-feed-items/work-limits'
import { collectPlanNodes } from '@vouchington/explain-plan'
import { results as firstResults, repeatedResults } from '../capture-results.mts'
import { assertMaxProcessedRows } from '../plan-max-processed-rows.mts'
import { withRollbackFixture } from './rollback-fixture.mts'
import { getExplainPlanCacheModes, runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { withSeedAnchorClock } from '../seed-clock.mts'
import { RSS_FEED_ITEM_SEED_COUNT } from '../seed-data/common.mts'
import { RSS_FEED_WEEKLY_WORKLOAD_ITEM_COUNT } from '../seed-data/rss-feed-weekly-workload.mts'

const RSS_FEED_SEEDED_ITEM_ROWS = RSS_FEED_ITEM_SEED_COUNT + RSS_FEED_WEEKLY_WORKLOAD_ITEM_COUNT + 1

const aliasRowCap = {
  kind: 'maxProcessedRows',
  relation: 'relation__rss_feed_item__category__topic_alias',
  max: RSS_FEED_SEEDED_ITEM_ROWS * 2,
} as const

const feedPageExpectations = [
  aliasRowCap,
  { kind: 'custom', name: 'rssFeedPageWorkload' },
  {
    kind: 'maxProcessedRows',
    relation: 'rss_feed_item_sources',
    max: RSS_FEED_SEEDED_ITEM_ROWS * 3,
  },
  { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: RSS_FEED_SEEDED_ITEM_ROWS * 2 },
  {
    kind: 'maxProcessedRows',
    relation: 'rss_feed_item_categories',
    max: RSS_FEED_SEEDED_ITEM_ROWS * 2,
  },
] as const

export function registerRssFeedPageScenario(
  scenarioId: string,
  allowEmptyResult = false,
  seededRows?: Record<string, number>,
): void {
  registerScenarioContract(scenarioId, {
    expectations: feedPageExpectations,
    seededRows,
    allowEmptyResult,
    crossPartition: {
      rss_feed_items: 'The personalized feed ranks source and topic matches within seven days.',
    },
  })
}

/** Completes a sparse fixture with fewer matches than the requested page size. */
export async function readSparseRssFeed(
  user: PrivateUser,
  options: RssFeedItemFeedOptions,
  firstPage?: RssFeedItemFeedResponse,
): Promise<RssFeedItemFeedResponse['results']> {
  const read = (after?: string) =>
    withSeedAnchorClock(() => getRssFeedItemFeedIds(user, { ...options, after }))
  let page = firstPage ?? (await read(options.after))
  const results = [...page.results]
  const cap = getRssFeedItemsWorkLimit('feed_inspected_row_cap')
  const maximumPages = Math.ceil(RSS_FEED_SEEDED_ITEM_ROWS / cap) + 1
  let after = options.after
  for (let index = 1; index < maximumPages && page.page_info.has_next_page; index += 1) {
    const next = page.page_info.end_cursor
    if (!next || next === after) throw new Error('Sparse RSS feed cursor must advance')
    after = next
    page = await read(after)
    results.push(...page.results)
  }
  if (page.page_info.has_next_page) throw new Error('Sparse RSS feed did not exhaust the fixture')
  return results
}

export async function runSparseRssFeedScenario(
  scenarioId: string,
  user: PrivateUser,
  options: RssFeedItemFeedOptions,
  assertResults: (results: RssFeedItemFeedResponse['results']) => void,
): Promise<void> {
  let first: RssFeedItemFeedResponse | undefined
  await runAndCapture(
    scenarioId,
    async () => {
      first = await getRssFeedItemFeedIds(user, options)
    },
    undefined,
    undefined,
    {
      // Validate the complete walk under this scenario's failure handler. The plan gate measures
      // the first page, so finish the functional walk after its SQL capture is closed.
      afterCapture: async () => assertResults(await readSparseRssFeed(user, options, first)),
    },
  )
}

export async function runRssFeedFirstAndContinuationScenarios(
  scenarioId: string,
  user: PrivateUser,
  options: RssFeedItemFeedOptions,
  suffix?: string,
): Promise<void> {
  let first: RssFeedItemFeedResponse | undefined
  registerRssFeedPageScenario(scenarioId)
  await runAndCapture(
    scenarioId,
    async () => {
      const page = await getRssFeedItemFeedIds(user, options)
      if (!page.page_info.has_next_page || !page.page_info.end_cursor)
        throw new Error(`${scenarioId} must contain a continuation page`)
      first = page
    },
    suffix,
  )
  const after = first?.page_info.end_cursor
  if (!first || !after) return
  const previousIds = new Set(first.results.map(row => row.id))
  const previousDirectStories = new Set(
    first.results
      .filter(row => row.delivery_type === 'direct' && row.story_id)
      .map(row => row.story_id),
  )
  registerRssFeedPageScenario(`${scenarioId}-after`)
  await runAndCapture(
    `${scenarioId}-after`,
    async () => {
      const next = await getRssFeedItemFeedIds(user, { ...options, after })
      if (
        !next.results.length ||
        next.results.some(
          row =>
            previousIds.has(row.id) ||
            (row.delivery_type === 'direct' &&
              row.story_id &&
              previousDirectStories.has(row.story_id)),
        )
      ) {
        throw new Error(`${scenarioId} continuation must contain new canonical deliveries`)
      }
    },
    suffix,
  )
}

export async function runRssFeedUnanalyzedAliasScenarios(user: PrivateUser): Promise<void> {
  const scenarioId = 'rss-feed-item-feed'
  await withRollbackFixture(async transaction => {
    // Shadow the analyzed table for both pages and their EXPLAIN passes. Without statistics
    // the old score predicate scanned the trending index once per item and exceeded the alias cap.
    await transaction(`/* prepareRssFeedAliasLinks */
      CREATE TEMP TABLE relation__rss_feed_item__category__topic_alias (
        LIKE public.relation__rss_feed_item__category__topic_alias INCLUDING INDEXES
      ) ON COMMIT DROP`)
    const { rowCount } = await transaction(`/* copyRssFeedAliasLinks */
      INSERT INTO pg_temp.relation__rss_feed_item__category__topic_alias
      SELECT * FROM public.relation__rss_feed_item__category__topic_alias`)
    if (!rowCount) throw new Error('RSS feed alias probes require seeded links')
    await runRssFeedFirstAndContinuationScenarios(scenarioId, user, {
      limit: 25,
      time_range: '1w',
    })
  })
  // Shape checks are advisory. Fail the run on excess alias work in either capture pass.
  for (const pass of [firstResults, repeatedResults]) {
    for (const page of [scenarioId, `${scenarioId}-after`]) {
      for (const mode of getExplainPlanCacheModes()) {
        const plan = pass.find(
          result => result.scenario_id === page && result.plan_cache_mode === mode,
        )
        if (!plan) throw new Error(`Missing ${page} capture for ${mode}`)
        assertMaxProcessedRows(plan, collectPlanNodes(plan.plan), aliasRowCap)
      }
    }
  }
}
