import { invalidateHackerNewsState } from './hacker-news-cache.mts'
import { beginTransaction, registerPostCommitAction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { getHackerNewsReferenceMaxValue } from './hacker-news-reference-limits.mts'

/**
 * The first refresh and canonical rewrite can each miss the other's uncommitted write.
 * Whichever commits last sees both facts here. An existing totals row already orders
 * replacement and cleanup, so refreshes only have to check newly inserted totals.
 */
export async function reconcileAliasedHackerNewsTotals(urlIds: string[]): Promise<void> {
  if (urlIds.length === 0) return
  await using query = await beginTransaction()
  const { rows } = await query<{ url_id: string }>(
    `/* reconcileAliasedHackerNewsTotals */
    DELETE FROM url_hacker_news_totals totals
    USING urls source
    WHERE totals.url_id = ANY($1::uuid[]) AND source.id = totals.url_id
      AND source.canonical_url_id IS NOT NULL
    RETURNING totals.url_id`,
    [urlIds],
  )
  const removedIds = rows.map(row => row.url_id)
  if (removedIds.length)
    registerPostCommitAction(query, () => invalidateHackerNewsState(removedIds))
  if (removedIds.length > 0) await removeSourceItems(removedIds, query)
  await query.commit()
}

export async function removeSourceHackerNewsReferences(
  sourceIds: string[],
  query: TransactionQuery,
): Promise<void> {
  // Take the totals lock before item locks, matching refreshes and retention.
  await query(
    `/* removeCanonicalSourceHackerNewsTotals */
    DELETE FROM url_hacker_news_totals WHERE url_id = ANY($1::uuid[])`,
    [sourceIds],
  )
  registerPostCommitAction(query, () => invalidateHackerNewsState(sourceIds))
  await removeSourceItems(sourceIds, query)
}

const limitFields = {
  url_hacker_news_stories: 'stories_per_url',
  url_hacker_news_comments: 'comments_per_url',
} as const

async function removeSourceItems(sourceIds: string[], query: TransactionQuery): Promise<void> {
  await removeItems('url_hacker_news_stories')
  await removeItems('url_hacker_news_comments')

  async function removeItems(table: 'url_hacker_news_stories' | 'url_hacker_news_comments') {
    await query(
      `/* removeCanonicalSourceHackerNewsReferences */
      WITH candidates AS (
        SELECT item.url_id, item.hacker_news_item_id
        FROM unnest($1::uuid[]) AS source(url_id)
        CROSS JOIN LATERAL (
          SELECT url_id, hacker_news_item_id FROM ${table}
          WHERE url_id = source.url_id ORDER BY hacker_news_item_id LIMIT $2
        ) AS item
      )
      DELETE FROM ${table} AS removed
      USING candidates
      WHERE removed.url_id = candidates.url_id
        AND removed.hacker_news_item_id = candidates.hacker_news_item_id`,
      [sourceIds, getHackerNewsReferenceMaxValue(limitFields[table])],
    )
  }
}
