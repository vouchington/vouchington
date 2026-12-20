import { SEED_PREFIX, runAndCapture, seedTopicId } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { searchRssFeedItems } from '../run-services.mts'
import { runSemanticRssSearchScenario } from './semantic-rss-search.mts'
import { runPreciseRssRecencyCursorScenario } from './precise-rss-cursor.mts'
import {
  RSS_FEED_WEEKLY_STORY_ID,
  RSS_FEED_WEEKLY_STORY_ITEM_COUNT,
} from '../seed-data/rss-feed-weekly-workload.mts'
import { partitionIndexLeaves } from '../partition-index-leaves.mts'

/**
 * Rows read per member of the seeded 1,000-member story: its eligible-scan row, its representative
 * lookup and slack. A walk of every member per member reads the story size squared.
 */
const STORY_ROWS_PER_MEMBER = 4
const STORY_ROW_CAP = RSS_FEED_WEEKLY_STORY_ITEM_COUNT * STORY_ROWS_PER_MEMBER

export async function runRssItemSearchScenarios(): Promise<void> {
  // RSS feed items search — by seeded feed id. The seed source rows intentionally share
  // hostnames across feeds, so this covers the broader shared-hostname source shape.
  const seedRssFeedId = `${SEED_PREFIX}-0800-7000-8000-000000000000`
  registerScenarioContract('rss-feed-items-search-by-rss-feed-source-group', {
    expectations: [],
    crossPartition: { rss_feed_items: 'RSS search ranks matching items across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-by-rss-feed-source-group',
    () => searchRssFeedItems({ rss_feed_ids: [seedRssFeedId], limit: 25 }),
    'by-rss-feed-source-group',
  )

  // RSS feed items search — by category topic
  registerScenarioContract('rss-feed-items-search-by-category-topic', {
    expectations: [],
    crossPartition: { rss_feed_items: 'RSS search ranks matching items across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-by-category-topic',
    () => searchRssFeedItems({ category_topic_ids: [seedTopicId], limit: 25 }),
    'by-category-topic',
  )

  // RSS feed items search — text search
  registerScenarioContract('rss-feed-items-search-text', {
    expectations: [],
    crossPartition: { rss_feed_items: 'RSS search ranks matching items across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-text',
    () => searchRssFeedItems({ text_search_query: 'seed', limit: 25 }),
    'text',
  )

  // RSS feed items search — media and cursor variants
  registerScenarioContract('rss-feed-items-search-playable-video', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: await partitionIndexLeaves('idx_crawls__url_id__id_desc'),
        anyOf: true,
      },
    ],
    crossPartition: {
      rss_feed_items: 'Videos page across publication dates.',
      crawls: 'Display crawls start at the canonical URL creation time.',
    },
  })
  await runAndCapture(
    'rss-feed-items-search-playable-video',
    () => searchRssFeedItems({ media_types: ['video'], limit: 25 }),
    'playable-video',
  )
  registerScenarioContract('rss-feed-items-search-media', {
    expectations: [],
    crossPartition: { rss_feed_items: 'RSS search ranks matching items across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-media',
    () => searchRssFeedItems({ media_types: ['article'], limit: 25 }),
    'media',
  )
  registerScenarioContract('rss-feed-items-search-cursor', {
    expectations: [],
    crossPartition: { rss_feed_items: 'RSS search ranks matching items across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-cursor',
    async () => {
      const firstPage = await searchRssFeedItems({ rss_feed_ids: [seedRssFeedId], limit: 10 })
      const after = firstPage.page_info.end_cursor
      if (after) await searchRssFeedItems({ rss_feed_ids: [seedRssFeedId], limit: 10, after })
    },
    'cursor',
  )
  registerScenarioContract('rss-feed-items-search-global-cursor', {
    expectations: [
      { kind: 'custom', name: 'paginationSpecial' },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: STORY_ROW_CAP },
      { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: STORY_ROW_CAP },
    ],
    crossPartition: { rss_feed_items: 'The global cursor pages RSS items across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-global-cursor',
    async () => {
      const firstPage = await searchRssFeedItems({ limit: 10 })
      const after = firstPage.page_info.end_cursor
      if (after) await searchRssFeedItems({ limit: 10, after })
    },
    'global-cursor',
  )
  // Every member of the weekly story passes the filters, so each one resolves its representative.
  // The story index walks stop at the first eligible member, so rows read stay linear in the story.
  registerScenarioContract('rss-feed-items-search-story-representative', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: STORY_ROW_CAP },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_sources',
        max: STORY_ROW_CAP,
      },
      {
        kind: 'usesIndexes',
        indexes: await partitionIndexLeaves('idx_rss_feed_items__story_id__votes_score_sort__id'),
        anyOf: true,
      },
    ],
    crossPartition: { rss_feed_items: 'The story filter reads one story across id ranges.' },
  })
  await runAndCapture(
    'rss-feed-items-search-story-representative',
    async () => {
      const page = await searchRssFeedItems({ story_id: RSS_FEED_WEEKLY_STORY_ID, limit: 10 })
      if (page.results.length !== 1 || page.results[0]?.story_id !== RSS_FEED_WEEKLY_STORY_ID)
        throw new Error('The 1,000-member story must collapse to one representative')
    },
    'story-representative',
  )
  await runSemanticRssSearchScenario()
  await runPreciseRssRecencyCursorScenario()
}
