import { write, type QueryOptions } from '@data-stores/psql'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import sql from 'sql-template-strings'
import { FIRST_RECIPIENT_UUID, type RecipientPage } from './reconcile-batches.mts'
import { rssFeedItemPageRecipientCtes } from './reconcile-rss-feed-item-recipient-sql.mts'
import type { RssFeedItemSnapshot } from './reconcile-rss-feed-item-writes.mts'

const snapshotColumns = `
    SELECT
      rss_feed_items.id AS rss_feed_item_id,
      urls.url,
      rss_feed_items.deleted_at,
      (rss_feed_items.deleted_at IS NULL AND `

const snapshotSources = `) AS is_content_eligible
    FROM rss_feed_items
    JOIN rss_feed_item_sources ON rss_feed_item_sources.rss_feed_item_id = rss_feed_items.id
    JOIN rss_feeds ON rss_feeds.id = rss_feed_item_sources.rss_feed_id
    JOIN urls ON urls.id = rss_feed_items.url_id
    WHERE rss_feed_items.id = `

const snapshotLimit = `
    ORDER BY rss_feed_item_sources.created_at ASC
    LIMIT 1`

export async function getRssFeedItemNotificationSnapshot(
  rssFeedItemId: string,
  options: QueryOptions = {},
): Promise<RssFeedItemSnapshot | null> {
  const query = sql`/* getRssFeedItemNotificationSnapshot */ `
  query.append(snapshotColumns)
  query.append(itemHasDiscoverableSourceSql('rss_feed_items.id'))
  query.append(snapshotSources)
  query.append(sql`${rssFeedItemId}`)
  query.append(snapshotLimit)
  const { rows } = await write<RssFeedItemSnapshot>(query, options)
  return rows[0] ?? null
}

export async function selectRssFeedItemNotificationRecipientPage(
  rssFeedItemId: string,
  page: RecipientPage,
) {
  const query = sql`/* selectRssFeedItemNotificationRecipientPage */ WITH snapshot AS (`
  query.append(snapshotColumns)
  query.append(itemHasDiscoverableSourceSql('rss_feed_items.id'))
  query.append(snapshotSources)
  query.append(sql`${rssFeedItemId}`)
  query.append(snapshotLimit)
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
