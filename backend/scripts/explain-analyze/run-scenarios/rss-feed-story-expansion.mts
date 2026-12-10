import type { PrivateUser } from '@services/users/types'
import type { RssFeedItemFeedOptions } from '@services/feeds/types'
import { getStoryRelatedItemsConfig } from '@services/stories/story-related-items-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { read } from '@data-stores/psql'
import { resolveRssFeedItemFeedPageOptions } from '@services/feeds/rss-feed-items/get-ids/page-options'
import { encodeScopedPreciseTimestampCursor } from '@modules/pagination'
import { runAndCapture } from '../run-support.mts'
import { withSeedAnchorClock } from '../seed-clock.mts'
import { getFeedStoryExpansions, getRssFeedItemFeedIds } from '../run-services.mts'
import {
  RSS_FEED_STORY_EXPANSION_USER_ID,
  RSS_FEED_WEEKLY_STORY_ID,
} from '../seed-data/rss-feed-weekly-workload.mts'
import { RSS_FEED_STORY_SIBLINGS_STORY_ID } from '../seed-data/rss-feed-story-expansion-siblings.mts'

const viewer = {
  __entity_type: 'user' as const,
  id: RSS_FEED_STORY_EXPANSION_USER_ID,
  username: 'seeduser19993',
  roles: [] as readonly string[],
} as PrivateUser

/**
 * The window walk reads at most `feed_expansion_window_scan_limit` feed rows whatever the viewer's
 * follow density, so every cap derives from that explicit bound, not from the seed. The page walk
 * has no such bound (only the seven-day horizon and its kept page size).
 */
/** Feed row reads per scanned id: the index-only scan, then the primary-key fetch to test it. */
const FEED_ROW_READS_PER_SCANNED_ID = 2
/** Source rows read per feed row read for the follow, mute and discoverability checks. */
const SOURCE_ROWS_PER_FEED_ROW = 6
/** Category rows read per feed row read for the topic follow and mute checks. */
const CATEGORY_ROWS_PER_FEED_ROW = 2
/** Fixed rows for the official-item lookup and the page's own matched row. */
const FIXED_ROWS = 50
/** Pages walked to find the one that places the story. */
const MAX_PAGES_TO_STORY = 200
/** Sorts after every real item id, so a cursor at a member's instant keeps that member. */
const MAX_UUID = 'ffffffff-ffff-ffff-ffff-ffffffffffff'

/**
 * The scenarios prove the window's row bound, so their caps hold whether or not the window reaches
 * any followed sibling. The 1,000-member story shows the bound on a sparse stream: the viewer
 * follows 20 of its 200 sources, so how many rows the scan needs to reach K followed siblings
 * depends on the seed's density, and the run logs that number. The window starts at the page's
 * request cursor, not at the placed row, so it also reads every item between the previous page's
 * last row and the story. For the siblings story the scenario therefore requests the page that
 * starts at its newest member, and the seed makes the members consecutive rows of the walk, so the
 * window's first four rows are the matched item and K followed siblings on every seed.
 */
export async function runRssFeedStoryExpansionScenario(): Promise<void> {
  await runExpansionScenario(
    'rss-feed-item-feed-story-expansion',
    25,
    RSS_FEED_WEEKLY_STORY_ID,
    false,
  )
  await runExpansionScenario(
    'rss-feed-item-feed-story-expansion-siblings',
    5,
    RSS_FEED_STORY_SIBLINGS_STORY_ID,
    true,
  )
}

/** The cursor of a page whose first row is the story's newest member. */
async function cursorAtNewestMember(
  storyId: string,
  options: RssFeedItemFeedOptions,
): Promise<string> {
  const { rows } = await read<{ sort_at: string }>(
    `/* rss-feed-item-feed-story-expansion-siblings.pageCursor */
      SELECT to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_at
      FROM rss_feed_items
      WHERE story_id = $1 AND deleted_at IS NULL
      ORDER BY published_at DESC, id DESC
      LIMIT 1`,
    [storyId],
  )
  if (!rows[0]) throw new Error(`The story ${storyId} must have a member`)
  const { cursorScope } = resolveRssFeedItemFeedPageOptions(viewer, options)
  return encodeScopedPreciseTimestampCursor(rows[0].sort_at, MAX_UUID, cursorScope)
}

async function runExpansionScenario(
  scenarioId: string,
  limit: number,
  storyId: string,
  expectSiblings: boolean,
): Promise<void> {
  const { feed_expansion_limit, feed_expansion_window_scan_limit: feedRowsRead } =
    getStoryRelatedItemsConfig()
  registerScenarioContract(scenarioId, {
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_items',
        max: FIXED_ROWS + feedRowsRead * FEED_ROW_READS_PER_SCANNED_ID,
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
  // On the seed anchor clock, as in capture, so a seed restored days later keeps its cutoff.
  const { options, placed } = await withSeedAnchorClock(() =>
    placeStory(scenarioId, limit, storyId, expectSiblings, feed_expansion_limit),
  )
  await runAndCapture(
    scenarioId,
    async () => {
      const expansions = await getFeedStoryExpansions(viewer, placed, options)
      const itemIds = expansions[storyId]?.item_ids
      if (!itemIds) throw new Error('The story must expand with at least its matched item')
      // The matched item, then K followed siblings when the seed puts them inside the window.
      if (expectSiblings && itemIds.length !== 1 + feed_expansion_limit)
        throw new Error(`The window must hold ${feed_expansion_limit} followed siblings`)
    },
    undefined,
    'getFeedStoryExpansions',
  )
}

/**
 * Walks the viewer's pages to the one that places the story; its request cursor starts the window.
 * The siblings scenario requests the page that starts at the story's newest member.
 */
async function placeStory(
  scenarioId: string,
  limit: number,
  storyId: string,
  expectSiblings: boolean,
  siblingCount: number,
) {
  const base = { feed_type: 'follow_rss_feeds', limit, time_range: '1w' } as const
  let after = expectSiblings ? await cursorAtNewestMember(storyId, base) : undefined
  for (let pageNumber = 0; pageNumber < MAX_PAGES_TO_STORY; pageNumber += 1) {
    const options: RssFeedItemFeedOptions = { ...base, after }
    const page = await getRssFeedItemFeedIds(viewer, options)
    if (page.results.some(result => result.story_id === storyId)) {
      await logRowsToReachSiblings(scenarioId, options, page.results, storyId, siblingCount)
      return { options, placed: page.results }
    }
    after = page.page_info.end_cursor ?? undefined
    if (!after) break
  }
  throw new Error(`The story ${storyId} must be placed on a page`)
}

/** Logs how many rows of the viewer's stream, from the page cursor, hold K followed siblings. */
async function logRowsToReachSiblings(
  scenarioId: string,
  options: RssFeedItemFeedOptions,
  placed: { story_id: string | null; entity_id: string }[],
  storyId: string,
  siblingCount: number,
): Promise<void> {
  if (siblingCount < 1) return
  const matched = placed.find(result => result.story_id === storyId)!.entity_id
  const { pageOptions } = resolveRssFeedItemFeedPageOptions(viewer, options)
  const cursor = pageOptions.cursorSortAt && pageOptions.cursorId
  const { rows } = await read<{ rn: string }>(
    `/* ${scenarioId}.rowsToReachSiblings */
      WITH walk AS (
        SELECT i.id, i.story_id, row_number() OVER (ORDER BY i.published_at DESC, i.id DESC) AS rn
        FROM rss_feed_items i
        WHERE i.deleted_at IS NULL AND i.published_at >= $1 AND i.id >= $2::uuid
          ${cursor ? 'AND (i.published_at, i.id) < ($7::timestamptz, $8::uuid)' : ''}
      )
      SELECT w.rn FROM walk w
      WHERE w.story_id = $3 AND w.id <> $4
        AND EXISTS (
          SELECT 1 FROM rss_feed_item_sources s
          JOIN relation__user__follow__rss_feed f
            ON f.object_id = s.rss_feed_id AND f.subject_id = $5 AND f.deleted_at IS NULL
          WHERE s.rss_feed_item_id = w.id)
      ORDER BY w.rn OFFSET $6 LIMIT 1`,
    [
      pageOptions.cutoffDate,
      pageOptions.itemCutoffId,
      storyId,
      matched,
      viewer.id,
      siblingCount - 1,
      ...(cursor ? [pageOptions.cursorSortAt, pageOptions.cursorId] : []),
    ],
  )
  console.log(
    `${scenarioId}: rows of the stream to reach ${siblingCount} followed siblings of the placed story: ${rows[0]?.rn ?? `none in the ${pageOptions.cutoffDate.toISOString()} week`} (scan limit ${getStoryRelatedItemsConfig().feed_expansion_window_scan_limit})`,
  )
}
