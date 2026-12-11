import { write } from '@data-stores/psql'
import { SEED_PREFIX, runAndCapture, seedUser } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { seedUuid } from '../seed-data/common.mts'
import {
  registerRssFeedPageScenario,
  runRssFeedFirstAndContinuationScenarios,
} from './rss-feed-pages.mts'
import { runRssFeedSparseFollowScenarios } from './rss-feed-sparse-follows.mts'
import { getPostIds, getRssFeedItemFeedIds, searchRssFeedItems } from '../run-services.mts'

export async function runFeedRssScenarios(): Promise<void> {
  // Capture global topic search before the personalized feed adjusts fixture visibility.
  const seedTopicIds = [`${SEED_PREFIX}-0400-7000-8000-000000000000`]
  registerScenarioContract('rss-feed-items-search-by-topic', {
    expectations: [],
    crossPartition: {
      rss_feed_items: 'Topic RSS search ranks eligible items across the requested window.',
    },
  })
  await runAndCapture('rss-feed-items-search-by-topic', () =>
    searchRssFeedItems({ topic_ids: seedTopicIds, limit: 25 }),
  )
  // Restore visibility for the item, source, and active-feed index-only walks after earlier fixtures.
  await write('/* prepareRssFeedPageUrlLookups */ REINDEX INDEX urls_pkey')
  await write('/* prepareRssFeedPageTopicLookups */ REINDEX INDEX topics_pkey')
  await write(
    '/* vacuumRssFeedPageWorkload */ VACUUM (FREEZE, INDEX_CLEANUP ON, TRUNCATE OFF) rss_feed_items_default, rss_feed_item_sources, rss_feeds',
  )
  await write(
    '/* prepareRssFeedPageWorkload */ REINDEX INDEX rss_feed_items_default_published_at_id_idx',
  )
  await write(
    '/* prepareRssFeedPageStoryLookups */ REINDEX INDEX rss_feed_items_default_story_id_published_at_id_idx',
  )
  await runRssFeedFirstAndContinuationScenarios('rss-feed-item-feed', seedUser, {
    limit: 25,
    time_range: '1w',
  })
  registerRssFeedPageScenario('rss-feed-item-feed-follow-rss-feeds')
  await runAndCapture('rss-feed-item-feed-follow-rss-feeds', () =>
    getRssFeedItemFeedIds(seedUser, {
      limit: 25,
      time_range: '1w',
      feed_type: 'follow_rss_feeds',
    }),
  )
  registerRssFeedPageScenario('rss-feed-item-feed-follow-topics')
  await runAndCapture('rss-feed-item-feed-follow-topics', () =>
    getRssFeedItemFeedIds(seedUser, {
      limit: 25,
      time_range: '1w',
      feed_type: 'follow_topics',
    }),
  )
  await runRssFeedFirstAndContinuationScenarios(
    'rss-feed-item-feed-sparse-source-filter',
    seedUser,
    {
      limit: 25,
      time_range: '1w',
      topic_ids: [seedUuid(0, '04')],
    },
  )
  await runRssFeedSparseFollowScenarios()
  registerScenarioContract('rss-feed-items-search', {
    expectations: [],
    crossPartition: {
      rss_feed_items: 'Global RSS search ranks eligible items across the requested window.',
    },
  })
  await runAndCapture('rss-feed-items-search', () => searchRssFeedItems({ limit: 25 }))
  registerScenarioContract('post-search-new', {
    expectations: [],
    crossPartition: { posts: 'Search ranks eligible posts across the requested week.' },
  })
  await runAndCapture('post-search-new', () =>
    getPostIds(seedUser, { limit: 25, time_range: '1w' }),
  )
  registerScenarioContract('post-search-best', {
    expectations: [],
    crossPartition: { posts: 'Search ranks eligible posts across the requested week.' },
  })
  await runAndCapture('post-search-best', () =>
    getPostIds(seedUser, { sort: 'best', limit: 25, time_range: '1w' }),
  )
  registerScenarioContract('post-search-hot', {
    expectations: [],
    crossPartition: { posts: 'Search ranks eligible posts across the requested week.' },
  })
  await runAndCapture('post-search-hot', () =>
    getPostIds(seedUser, { sort: 'hot', limit: 25, time_range: '1w' }),
  )
  registerRssFeedPageScenario('rss-feed-item-feed-related-posts')
  await runAndCapture('rss-feed-item-feed-related-posts', () =>
    getRssFeedItemFeedIds(seedUser, {
      limit: 25,
      time_range: '1w',
      has_related_posts: true,
    }),
  )
}
