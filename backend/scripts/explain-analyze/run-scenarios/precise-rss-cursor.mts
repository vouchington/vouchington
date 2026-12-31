import { beginTransaction, read } from '@data-stores/psql'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { getEntityRelationsWorkLimit } from '@services/entity-relations/work-limits'
import sql from 'sql-template-strings'
import {
  buildRssFeedItemSearchPageInfo,
  getRssFeedItemSearchCursorScope,
  searchRssFeedItems,
} from '../run-services.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

import { RSS_RECENCY_LATE_CURSOR_PAGE_SIZE } from '../seed-data/common.mts'

export async function runPreciseRssRecencyCursorScenario(): Promise<void> {
  const { rows } = await read<{ id: string; timestamp: string }>(
    `/* explainRssRecencyLateBoundary */
     SELECT items.id,
       to_char(items.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS timestamp
     FROM rss_feed_items items
     JOIN rss_feed_item_guids ids ON ids.id = items.id
     WHERE ids.guid = 'seed-item-guid-20000'`,
  )
  if (rows.length !== 1) throw new Error('RSS late cursor boundary must name one seeded item')
  const options = { limit: RSS_RECENCY_LATE_CURSOR_PAGE_SIZE }
  const { end_cursor: after } = buildRssFeedItemSearchPageInfo(
    [{ id: rows[0].id, cursor_published_at: rows[0].timestamp }],
    true,
    getRssFeedItemSearchCursorScope(options),
  )
  if (!after) throw new Error('RSS late cursor boundary must produce a continuation cursor')
  registerScenarioContract('rss-feed-items-search-global-late-cursor', {
    expectations: [
      { kind: 'custom', name: 'rssRecencyCursor' },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_items',
        max: RSS_RECENCY_LATE_CURSOR_PAGE_SIZE + 1,
      },
    ],
    crossPartition: {
      rss_feed_items: 'The published-at cursor orders RSS items across id ranges.',
    },
  })
  await runAndCapture('rss-feed-items-search-global-late-cursor', async () => {
    const result = await searchRssFeedItems({ ...options, after })
    if (result.results.length !== options.limit || !result.page_info.has_next_page) {
      throw new Error('RSS late cursor must return a full page with lookahead')
    }
  })
  await runUnreadSearchScenario()
}

async function runUnreadSearchScenario(): Promise<void> {
  const cap = getEntityRelationsWorkLimit('unread_candidate_limit')
  // Keep the read prefix much larger than one scan window even when operators lower the limit.
  const readPrefixSize = 1_000
  await using transaction = await beginTransaction()
  const seedQuery = sql`/* seedMostlyReadRssSearch */
    INSERT INTO relation__user__read__rss_feed_item (subject_id, object_id)
    SELECT ${seedUser.id}::uuid, item.id
    FROM rss_feed_items item
    WHERE item.deleted_at IS NULL AND `
    .append(itemHasDiscoverableSourceSql('item.id'))
    .append(sql` ORDER BY item.published_at DESC, item.id DESC LIMIT ${readPrefixSize}`)
  await transaction(seedQuery)

  const scenario = 'rss-feed-items-search-unread-mostly-read'
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'relation__user__read__rss_feed_item', max: cap },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: cap + 1 },
    ],
    crossPartition: {
      rss_feed_items: 'The bounded recency scan orders candidates across id ranges.',
    },
  })
  await runAndCapture(
    scenario,
    async () => {
      const page = await searchRssFeedItems(
        { currentUserId: seedUser.id, read: false, limit: 25 },
        { query: transaction },
      )
      if (page.results.length || !page.page_info.has_next_page || !page.page_info.end_cursor)
        throw new Error('The read-only candidate window must return an empty page with a cursor')
    },
    undefined,
    'searchRssFeedItems',
    { exactCapturedNames: ['searchRssFeedItems'], transaction },
  )
}
