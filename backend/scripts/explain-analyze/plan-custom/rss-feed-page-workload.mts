import {
  collectPlanNodes,
  type ExplainResult,
  getLargeTableSeqScanRelations,
  processedRows,
} from '@vouchington/explain-plan'
import {
  getRssFeedItemsWorkLimit,
  rssFeedItemsWorkMaxValues,
} from '@services/rss-feed-items/work-limits'
import { SEEDED_ROWS_BY_RELATION } from '../plan-seeded-rows.mts'
import { SEMANTIC_RSS_STORY_MEMBER_COUNT } from '../seed-data/semantic-rss-feed-items.mts'
import { STORY_POST_RELATED_URL_PROJECTION_SEED_COUNT } from '../seed-data/story-post-related-url-projection.mts'
import { baseRelationName } from '../plan-nodes.mts'
import { PLAN_ANALYSIS_OPTIONS } from '../plan-analysis-options.mts'
import {
  RSS_FEED_WEEKLY_STORY_ITEM_COUNT,
  RSS_FEED_WEEKLY_WORKLOAD_SOURCE_COUNT,
} from '../seed-data/rss-feed-weekly-workload.mts'
import { HOSTNAME_COUNT, RSS_FEED_SEED_COUNT } from '../seed-data/common.mts'
import { RSS_FEED_PAGE_CEILINGS } from './rss-feed-page-workload-ceilings.mts'

const TOTAL_RSS_ITEM_ROWS = SEEDED_ROWS_BY_RELATION.rss_feed_items!
const INSPECTED_ROW_CAP = rssFeedItemsWorkMaxValues.feed_inspected_row_cap
const MAX_SOURCES_PER_BASE_ITEM = Math.ceil(RSS_FEED_SEED_COUNT / HOSTNAME_COUNT)
const TOTAL_RSS_SOURCE_ROWS = SEEDED_ROWS_BY_RELATION.rss_feed_item_sources!
const MAX_SOURCE_MEMBERSHIP_PASSES = 2
const MAX_CATEGORY_MEMBERSHIP_PASSES = 2
const ANCILLARY_CATEGORY_ROW_ALLOWANCE = 1_000
const TOTAL_STORY_MEMBER_ROWS =
  RSS_FEED_WEEKLY_STORY_ITEM_COUNT +
  STORY_POST_RELATED_URL_PROJECTION_SEED_COUNT +
  SEMANTIC_RSS_STORY_MEMBER_COUNT

/** Gates the single-statement personalized feed against the measured seeded item corpus. */
export function assertRssFeedPageWorkloadIsBounded(result: ExplainResult): void {
  const scenarioId = result.scenario_id
  if (!scenarioId?.startsWith('rss-feed-item-feed')) return
  const ceiling = RSS_FEED_PAGE_CEILINGS[scenarioId]
  if (!ceiling) throw new Error(`Add measured RSS feed page ceilings for ${scenarioId}`)
  const [maxDeliveryRows, maxSharedBlocks] = ceiling
  const maxInspectedRows = Math.min(maxDeliveryRows, INSPECTED_ROW_CAP)
  const nodes = collectPlanNodes(result.plan)
  const sequentialRelations = getLargeTableSeqScanRelations(result, PLAN_ANALYSIS_OPTIONS)
  if (sequentialRelations.length)
    throw new Error(
      `${result.name} must keep the week and membership filters indexed; sequential scans: ${sequentialRelations.join(', ')}`,
    )
  const rssItemsProcessed = nodes
    .filter(node => baseRelationName(node) === 'rss_feed_items')
    .reduce((sum, node) => sum + processedRows(node), 0)
  const sourcesProcessed = nodes
    .filter(node => baseRelationName(node) === 'rss_feed_item_sources')
    .reduce((sum, node) => sum + processedRows(node), 0)
  const categoriesProcessed = nodes
    .filter(node => baseRelationName(node) === 'rss_feed_item_categories')
    .reduce((sum, node) => sum + processedRows(node), 0)
  const storyProbeRows = nodes
    .filter(node => /^feed_story_member(?:_\d+)?$/.test(String(node['Alias'])))
    .reduce((sum, node) => sum + processedRows(node), 0)
  const indexNames = new Set(
    nodes
      .map(node => (typeof node['Index Name'] === 'string' ? node['Index Name'] : ''))
      .filter(indexName => indexName.length > 0),
  )
  const joinRowsRejected = nodes.reduce(
    (sum, node) =>
      sum + Number(node['Rows Removed by Join Filter'] ?? 0) * Number(node['Actual Loops'] ?? 1),
    0,
  )
  const directWalk = nodes.filter(
    node =>
      /^feed_item(?:_\d+)?$/.test(String(node['Alias'])) && Number(node['Actual Loops'] ?? 0) > 0,
  )
  const followedItemLookup =
    result.query_text.includes('use_follow_links') &&
    directWalk.length > 0 &&
    directWalk.every(
      node =>
        /^(?:idx_)?rss_feed_items.*_pkey$/.test(String(node['Index Name'])) &&
        /\bid = /.test(String(node['Index Cond'])),
    )
  const deliveryRows = nodes
    .filter(
      node =>
        (baseRelationName(node) === 'rss_feed_items' &&
          /^feed_item(?:_\d+)?$/.test(String(node['Alias']))) ||
        baseRelationName(node) === 'rss_feed_item_feed_shares',
    )
    .reduce((sum, node) => sum + processedRows(node), 0)
  const inspection = nodes.filter(node => node['Node Type'] === 'WindowAgg')
  const inspectedRows = inspection.reduce((sum, node) => sum + processedRows(node), 0)

  if (
    inspection.length !== 1 ||
    inspectedRows > maxInspectedRows ||
    deliveryRows > maxDeliveryRows
  ) {
    throw new Error(
      `${scenarioId} inspected ${inspectedRows} deliveries in ${inspection.length} streams and read ${deliveryRows} driver rows; expected one stream of at most ${maxInspectedRows} and at most ${maxDeliveryRows} driver rows`,
    )
  }
  const sharedBlocks =
    Number(nodes[0]?.['Shared Hit Blocks'] ?? 0) + Number(nodes[0]?.['Shared Read Blocks'] ?? 0)
  if (sharedBlocks > maxSharedBlocks)
    throw new Error(
      `${scenarioId} used ${sharedBlocks} shared blocks; expected at most ${maxSharedBlocks}`,
    )
  if (
    scenarioId === 'rss-feed-item-feed-weekly-selective-text' &&
    inspectedRows !== getRssFeedItemsWorkLimit('feed_inspected_row_cap')
  )
    throw new Error(`${result.name} must exercise the RSS feed inspection cap`)
  if (rssItemsProcessed > TOTAL_RSS_ITEM_ROWS * 2)
    throw new Error(
      `${result.name} processed ${rssItemsProcessed} RSS item rows; seeded corpus contains ${TOTAL_RSS_ITEM_ROWS} items`,
    )
  if (sourcesProcessed > TOTAL_RSS_SOURCE_ROWS * MAX_SOURCE_MEMBERSHIP_PASSES)
    throw new Error(
      `${result.name} processed ${sourcesProcessed} source rows; the corpus permits ${MAX_SOURCE_MEMBERSHIP_PASSES} membership passes over ${TOTAL_RSS_SOURCE_ROWS} source links`,
    )
  // Follow and mute each probe item categories. Winner lookups can revisit the
  // story cohorts; small ancillary fixtures are outside the base/weekly ledger.
  const categoryRowCeiling =
    (SEEDED_ROWS_BY_RELATION.rss_feed_item_categories! +
      TOTAL_STORY_MEMBER_ROWS +
      ANCILLARY_CATEGORY_ROW_ALLOWANCE) *
    MAX_CATEGORY_MEMBERSHIP_PASSES
  if (categoriesProcessed > categoryRowCeiling)
    throw new Error(
      `${result.name} processed ${categoriesProcessed} category rows; the seeded category corpus, story revisits and ancillary fixtures permit ${categoryRowCeiling} follow/mute probes`,
    )
  const joinRejectionCeiling =
    TOTAL_RSS_ITEM_ROWS *
    MAX_SOURCES_PER_BASE_ITEM *
    RSS_FEED_WEEKLY_WORKLOAD_SOURCE_COUNT *
    MAX_SOURCE_MEMBERSHIP_PASSES
  if (joinRowsRejected > joinRejectionCeiling)
    throw new Error(
      `${result.name} rejected ${joinRowsRejected} RSS membership join rows; the corpus/follow-source cross product is at most ${joinRejectionCeiling}`,
    )
  if (storyProbeRows > TOTAL_STORY_MEMBER_ROWS * 2)
    throw new Error(
      `${result.name} examined ${storyProbeRows} story winner rows; the ${TOTAL_STORY_MEMBER_ROWS} members across the seeded story cohorts must use indexed winner probes`,
    )
  if (
    /\bMATERIALIZED\b/i.test(result.query_text) ||
    !/story_id\s+IS\s+NULL\s+OR\s+NOT\s+EXISTS/i.test(result.query_text) ||
    /candidate_(?:feed|topic)|source_limit|max_windows_per_page/i.test(result.query_text)
  ) {
    throw new Error(`${result.name} must use an ordered delivery walk and indexed story probes`)
  }
  if (Number(nodes[0]?.['Actual Rows'] ?? 0) > 0) {
    if (!indexNames.has('idx_rss_feed_item_sources__item_feed'))
      throw new Error(
        `${result.name} must probe source membership through idx_rss_feed_item_sources__item_feed`,
      )
    if (
      directWalk.length > 0 &&
      !followedItemLookup &&
      !result.query_text.includes('search_vector @@') &&
      !nodes.some(node => {
        const indexName = node['Index Name']
        return (
          /^feed_item(?:_\d+)?$/.test(String(node['Alias'])) &&
          Number(node['Actual Loops'] ?? 0) > 0 &&
          typeof indexName === 'string' &&
          !indexName.includes('story_id') &&
          (/^(?:idx_rss_feed_items__published_at__id|idx_rss_feed_items__media_type__published)$/.test(
            indexName,
          ) ||
            /(?:^|_)(?:media_type_)?published_at_id_idx$/.test(indexName))
        )
      })
    )
      throw new Error(`${result.name} must walk recent RSS items through a published_at/id index`)
    if (
      storyProbeRows > 0 &&
      !nodes.some(node => {
        const indexName = node['Index Name']
        return (
          /^feed_story_member(?:_\d+)?$/.test(String(node['Alias'])) &&
          Number(node['Actual Loops'] ?? 0) > 0 &&
          typeof indexName === 'string' &&
          (indexName === 'idx_rss_feed_items__story_id__published_at__id' ||
            /story_id_published_at_id_idx$/.test(indexName))
        )
      })
    )
      throw new Error(
        `${result.name} must probe story winners through a story_id/published_at/id index`,
      )
    if (scenarioId.includes('follow-topics') && !indexNames.has('rss_feed_item_categories_pkey'))
      throw new Error(
        `${result.name} must probe followed categories by the item-leading rss_feed_item_categories_pkey`,
      )
  }
}
