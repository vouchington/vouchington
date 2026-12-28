import { write, type QueryOptions } from '@data-stores/psql'
import { feedIsEnabledAndDiscoverableSql } from '@modules/feed-query-builders/discoverability-sql'
import sql from 'sql-template-strings'
import { FIRST_RECIPIENT_UUID, type RecipientPage } from './reconcile-batches.mts'
import { rssFeedItemPageRecipientCtes } from './reconcile-rss-feed-item-recipient-sql.mts'
import type { RssFeedItemSnapshot } from './reconcile-rss-feed-item-writes.mts'

/**
 * One row for an item that has a source. The feed check is a scalar subquery because PostgreSQL
 * never turns one into a join: planned as a join on tables without statistics, as in a database
 * that is still loading, this query reads every feed and every source for each item. The foreign
 * key from a source to its feed makes a separate check that the feed exists unnecessary.
 */
const snapshotColumns = `
    SELECT
      rss_feed_items.id AS rss_feed_item_id,
      urls.url,
      rss_feed_items.deleted_at,
      (rss_feed_items.deleted_at IS NULL AND EXISTS (
        SELECT 1 FROM rss_feed_item_sources source
        WHERE source.rss_feed_item_id = rss_feed_items.id AND (
          SELECT feed.deleted_at IS NULL AND `

const snapshotSources = `
          FROM rss_feeds feed
          WHERE feed.id = source.rss_feed_id
        )
      )) AS is_content_eligible
    FROM rss_feed_items
    JOIN urls ON urls.id = rss_feed_items.url_id
    WHERE EXISTS (
        SELECT 1 FROM rss_feed_item_sources source
        WHERE source.rss_feed_item_id = rss_feed_items.id
      )
      AND rss_feed_items.id = `

export async function getRssFeedItemNotificationSnapshot(
  rssFeedItemId: string,
  options: QueryOptions = {},
): Promise<RssFeedItemSnapshot | null> {
  const query = sql`/* getRssFeedItemNotificationSnapshot */ `
  query.append(snapshotColumns)
  query.append(feedIsEnabledAndDiscoverableSql('feed'))
  query.append(snapshotSources)
  query.append(sql`${rssFeedItemId}`)
  const { rows } = await write<RssFeedItemSnapshot>(query, options)
  return rows[0] ?? null
}

export async function selectRssFeedItemNotificationRecipientPage(
  rssFeedItemId: string,
  page: RecipientPage,
) {
  const query = sql`/* selectRssFeedItemNotificationRecipientPage */ WITH snapshot AS (`
  query.append(snapshotColumns)
  query.append(feedIsEnabledAndDiscoverableSql('feed'))
  query.append(snapshotSources)
  query.append(sql`${rssFeedItemId}`)
  query.append(sql`),
    recipient_page_bounds AS (
      SELECT ${page.afterUserId}::uuid AS after_user_id,
        ${page.limit}::int AS page_size,
        ${FIRST_RECIPIENT_UUID}::uuid AS first_user_id
    ), `)
  query.append(rssFeedItemPageRecipientCtes)
  query.append(sql`
    SELECT rss_feed_item_id, url,
      CASE WHEN is_content_eligible
        THEN COALESCE(
          (SELECT array_agg(user_id ORDER BY user_id) FROM recipients),
          ARRAY[]::uuid[]
        )
        ELSE ARRAY[]::uuid[]
      END AS recipient_ids
    FROM snapshot`)
  const { rows } = await write<{ rss_feed_item_id: string; url: string; recipient_ids: string[] }>(
    query,
    undefined,
    { retryCheckout: false },
  )
  return rows[0] ?? null
}
