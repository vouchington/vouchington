import type { PrivateUser } from '@services/users/types'
import type { RssFeedItemFeedOptions } from '@services/feeds/types'
import { getStoryRelatedItemsConfig } from '@services/stories/story-related-items-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { getFeedStoryExpansions, getRssFeedItemFeedIds } from '../run-services.mts'
import {
  RSS_FEED_STORY_EXPANSION_USER_ID,
  RSS_FEED_WEEKLY_STORY_ID,
} from '../seed-data/rss-feed-weekly-workload.mts'

const viewer = {
  __entity_type: 'user' as const,
  id: RSS_FEED_STORY_EXPANSION_USER_ID,
  username: 'seeduser19993',
  roles: [] as readonly string[],
} as PrivateUser

/**
 * Feed rows the window walk reads per eligible window item. The viewer follows 20 of the 200
 * sources, so few of the week's rows pass the follow filter; the seed reads 17 to 82 feed rows per
 * window item depending on where the cursor sits. It scales the walk with the window, which scales
 * with the page size.
 */
const FEED_ROWS_READ_PER_WINDOW_ITEM = 100
/** Source rows read per feed row read for the follow, mute and discoverability checks. */
const SOURCE_ROWS_PER_FEED_ROW = 6
/** Category rows read per feed row read for the topic follow and mute checks. */
const CATEGORY_ROWS_PER_FEED_ROW = 2
/** Fixed rows for the official-item lookup and the page's own matched row. */
const FIXED_ROWS = 20
/** Pages walked to find the one that places the story. */
const MAX_PAGES_TO_STORY = 40

/**
 * The viewer follows 20 of the 200 sources of the 1,000-member story. The expansion reads the
 * feed's own window of page size x window pages eligible items, never the story, so its rows read
 * follow the page size: a 25-item page and a 5-item page both fill K from followed siblings in
 * their window, and read in proportion to it.
 */
export async function runRssFeedStoryExpansionScenario(): Promise<void> {
  await runExpansionScenario('rss-feed-item-feed-story-expansion', 25)
  await runExpansionScenario('rss-feed-item-feed-story-expansion-siblings', 5)
}

async function runExpansionScenario(scenarioId: string, limit: number): Promise<void> {
  const { feed_expansion_limit, feed_expansion_window_pages } = getStoryRelatedItemsConfig()
  const feedRowsRead = limit * feed_expansion_window_pages * FEED_ROWS_READ_PER_WINDOW_ITEM
  registerScenarioContract(scenarioId, {
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_items',
        max: FIXED_ROWS + feedRowsRead,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_sources',
        max: FIXED_ROWS + feedRowsRead * SOURCE_ROWS_PER_FEED_ROW,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_categories',
        max: FIXED_ROWS + feedRowsRead * CATEGORY_ROWS_PER_FEED_ROW,
      },
    ],
    crossPartition: { rss_feed_items: 'The window walks the week across id ranges.' },
  })
  // Walk the viewer's pages to the one that places the story; its cursor starts the window.
  let after: string | undefined
  let options: RssFeedItemFeedOptions = {}
  let placed: Awaited<ReturnType<typeof getRssFeedItemFeedIds>>['results'] = []
  for (let pageNumber = 0; pageNumber < MAX_PAGES_TO_STORY; pageNumber += 1) {
    options = { feed_type: 'follow_rss_feeds', limit, time_range: '1w', after }
    const page = await getRssFeedItemFeedIds(viewer, options)
    if (page.results.some(result => result.story_id === RSS_FEED_WEEKLY_STORY_ID)) {
      placed = page.results
      break
    }
    after = page.page_info.end_cursor ?? undefined
    if (!after) break
  }
  await runAndCapture(
    scenarioId,
    async () => {
      const expansions = await getFeedStoryExpansions(viewer, placed, options)
      const itemIds = expansions[RSS_FEED_WEEKLY_STORY_ID]?.item_ids
      if (!itemIds) throw new Error('The 1,000-member story must be placed on a page')
      // The matched item, then K followed siblings from the window.
      if (itemIds.length !== 1 + feed_expansion_limit)
        throw new Error(`The window must hold ${feed_expansion_limit} followed siblings`)
    },
    undefined,
    'getFeedStoryExpansions',
  )
}
