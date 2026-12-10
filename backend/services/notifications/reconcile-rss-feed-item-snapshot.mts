import { write, type QueryOptions } from '@data-stores/psql'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { FIRST_RECIPIENT_UUID, type RecipientPage } from './reconcile-batches.mts'
import {
  rssFeedItemRecipientCtes,
  type RssFeedItemSnapshot,
} from './reconcile-rss-feed-item-writes.mts'

const snapshotSelect = `
    SELECT
      rss_feed_items.id AS rss_feed_item_id,
      urls.url,
      rss_feed_items.deleted_at,
      (rss_feed_items.deleted_at IS NULL AND
        ${itemHasDiscoverableSourceSql('rss_feed_items.id').text}) AS is_content_eligible
    FROM rss_feed_items
    JOIN rss_feed_item_sources ON rss_feed_item_sources.rss_feed_item_id = rss_feed_items.id
    JOIN rss_feeds ON rss_feeds.id = rss_feed_item_sources.rss_feed_id
    JOIN urls ON urls.id = rss_feed_items.url_id
    WHERE rss_feed_items.id = $1
    ORDER BY rss_feed_item_sources.created_at ASC
    LIMIT 1`

export async function getRssFeedItemNotificationSnapshot(
  rssFeedItemId: string,
  options: QueryOptions = {},
): Promise<RssFeedItemSnapshot | null> {
  const { rows } = await write<RssFeedItemSnapshot>(
    `/* getRssFeedItemNotificationSnapshot */ ${snapshotSelect}`,
    [rssFeedItemId],
    options,
  )
  return rows[0] ?? null
}

export async function selectRssFeedItemNotificationRecipientPage(
  rssFeedItemId: string,
  page: RecipientPage,
) {
  const { rows } = await write<{ rss_feed_item_id: string; url: string; recipient_ids: string[] }>(
    `/* selectRssFeedItemNotificationRecipientPage */
    WITH snapshot AS (${snapshotSelect}),
      ${rssFeedItemRecipientCtes(page.afterUserId === null ? 'first' : 'continuation')}
    SELECT rss_feed_item_id, url,
      CASE WHEN is_content_eligible
        THEN ARRAY(SELECT user_id FROM recipients ORDER BY user_id)
        ELSE ARRAY[]::uuid[]
      END AS recipient_ids
    FROM snapshot`,
    [rssFeedItemId, page.afterUserId ?? FIRST_RECIPIENT_UUID, page.limit],
    { retryCheckout: false },
  )
  return rows[0] ?? null
}
