import { write } from '@data-stores/psql'
import { seedUuid } from '../seed-data/common.mts'
import {
  RSS_FEED_WEEKLY_STORY_ID,
  RSS_FEED_WEEKLY_STORY_TOKEN,
  RSS_FEED_WEEKLY_WORKLOAD_RARE_TOKEN,
  RSS_FEED_WEEKLY_WORKLOAD_SOURCE_COUNT,
  RSS_FEED_WEEKLY_WORKLOAD_OUTSIDE_TOKEN,
} from '../seed-data/rss-feed-weekly-workload.mts'
import { heavyFollowUser } from '../run-support.mts'
import { runRssFeedStoryExpansionScenario } from './rss-feed-story-expansion.mts'
import {
  registerRssFeedPageScenario,
  runRssFeedFirstAndContinuationScenarios,
  runSparseRssFeedScenario,
} from './rss-feed-pages.mts'

export async function runRssFeedWeeklyFilterScenarios(): Promise<void> {
  await runRssFeedStoryExpansionScenario()
  registerRssFeedPageScenario('rss-feed-item-feed-heavy-story-skew')
  await runSparseRssFeedScenario(
    'rss-feed-item-feed-heavy-story-skew',
    heavyFollowUser,
    {
      feed_type: 'all',
      limit: 25,
      time_range: '1w',
      text_search_query: RSS_FEED_WEEKLY_STORY_TOKEN,
    },
    story => {
      if (story.length !== 1 || story[0]?.story_id !== RSS_FEED_WEEKLY_STORY_ID)
        throw new Error('RSS story-skew scenario must return one canonical direct representative')
    },
  )
  await write('/* flushWeeklyRssSearchPendingList */ VACUUM rss_feed_items')
  registerRssFeedPageScenario('rss-feed-item-feed-weekly-selective-text')
  await runSparseRssFeedScenario(
    'rss-feed-item-feed-weekly-selective-text',
    heavyFollowUser,
    {
      feed_type: 'all',
      limit: 25,
      time_range: 'all',
      text_search_query: RSS_FEED_WEEKLY_WORKLOAD_RARE_TOKEN,
    },
    rare => {
      if (rare.length !== 2)
        throw new Error('Weekly selective RSS text search must find its two oldest in-window items')
    },
  )
  await runRssFeedFirstAndContinuationScenarios(
    'rss-feed-item-feed-hashtag-topic-filter',
    heavyFollowUser,
    {
      feed_type: 'follow_rss_feeds',
      limit: 25,
      time_range: '1w',
      hashtag_topic_ids: [seedUuid(RSS_FEED_WEEKLY_WORKLOAD_SOURCE_COUNT - 1, '04')],
    },
  )
  for (const [scenarioId, time_range] of [
    ['rss-feed-item-feed-1m', '1m'],
    ['rss-feed-item-feed-1y', '1y'],
    ['rss-feed-item-feed-all-time', 'all'],
  ] as const) {
    await runRssFeedFirstAndContinuationScenarios(scenarioId, heavyFollowUser, {
      feed_type: 'all',
      limit: 25,
      time_range,
    })
    const outsideScenarioId = `${scenarioId}-outside-window`
    registerRssFeedPageScenario(outsideScenarioId, true)
    await runSparseRssFeedScenario(
      outsideScenarioId,
      heavyFollowUser,
      {
        feed_type: 'all',
        limit: 25,
        time_range,
        text_search_query: RSS_FEED_WEEKLY_WORKLOAD_OUTSIDE_TOKEN,
      },
      outside => {
        if (outside.length !== 0)
          throw new Error(
            `${time_range} RSS feed query included an item older than the seven-day horizon`,
          )
      },
    )
  }
}
