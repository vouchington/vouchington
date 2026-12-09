import type { PrivateUser } from '@services/users/types'
import { getStoryRelatedItemsConfig } from '@services/stories/story-related-items-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { partitionIndexLeaves } from '../partition-index-leaves.mts'
import { runAndCapture } from '../run-support.mts'
import { getFeedStoryExpansions, getRssFeedItemFeedIds } from '../run-services.mts'
import {
  RSS_FEED_STORY_EXPANSION_USER_ID,
  RSS_FEED_WEEKLY_STORY_ID,
  RSS_FEED_WEEKLY_STORY_TOKEN,
} from '../seed-data/rss-feed-weekly-workload.mts'

const viewer = {
  __entity_type: 'user' as const,
  id: RSS_FEED_STORY_EXPANSION_USER_ID,
  username: 'seeduser19993',
  roles: [] as readonly string[],
} as PrivateUser

/** Slack for the planner's index, heap and recheck counts on top of one row per examined member. */
const ROWS_PER_EXAMINED_MEMBER = 2
/** Source rows read per examined member for the follow, mute and discoverability checks. */
const SOURCE_ROWS_PER_EXAMINED_MEMBER = 6

/**
 * The viewer follows 20 of the 200 sources, so most of the 1,000-member story's top-ranked members
 * are not followed. The expansion examines at most the scan limit of members per story, so its
 * rows read follow page stories x (1 + K + scan limit), not the story size.
 */
export async function runRssFeedStoryExpansionScenario(): Promise<void> {
  const scenarioId = 'rss-feed-item-feed-story-expansion'
  const { feed_expansion_limit, feed_expansion_scan_limit } = getStoryRelatedItemsConfig()
  const pageStories = 1
  const examined = pageStories * (1 + feed_expansion_limit + feed_expansion_scan_limit)
  registerScenarioContract(scenarioId, {
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_items',
        max: examined * ROWS_PER_EXAMINED_MEMBER,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_sources',
        max: examined * SOURCE_ROWS_PER_EXAMINED_MEMBER,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_categories',
        max: examined * ROWS_PER_EXAMINED_MEMBER,
      },
      {
        kind: 'usesIndexes',
        indexes: await partitionIndexLeaves('idx_rss_feed_items__story_id__votes_score_sort__id'),
        anyOf: true,
      },
    ],
    crossPartition: { rss_feed_items: 'The story walk reads one story across id ranges.' },
  })
  await runAndCapture(
    scenarioId,
    async () => {
      const page = await getRssFeedItemFeedIds(viewer, {
        feed_type: 'follow_rss_feeds',
        limit: 25,
        time_range: '1w',
        text_search_query: RSS_FEED_WEEKLY_STORY_TOKEN,
      })
      const expansions = await getFeedStoryExpansions(viewer, page.results, {
        feed_type: 'follow_rss_feeds',
      })
      const itemIds = expansions[RSS_FEED_WEEKLY_STORY_ID]?.item_ids
      // Followed members rank below the first scan-limit unfollowed ones, so the scan ends with
      // only the matched item: the cap, not the story size, bounds the work.
      if (page.results.length !== pageStories || !itemIds?.includes(page.results[0]!.entity_id))
        throw new Error('The 1,000-member story must expand with its matched item')
    },
    undefined,
    'getFeedStoryExpansions',
  )
}
