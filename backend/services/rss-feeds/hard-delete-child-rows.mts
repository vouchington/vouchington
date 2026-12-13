import type { TransactionQuery } from '@data-stores/psql'
import type { RssFeedHardDeleteChildPhase } from '@queues/rss-feed-maintenance/types'

export async function listHardDeleteRssFeedChildRows(
  query: TransactionQuery,
  feedId: string,
  phase: RssFeedHardDeleteChildPhase,
  limit: number,
): Promise<{ id: string }[]> {
  switch (phase) {
    case 'setting_changes':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:settingChanges */
        SELECT id FROM rss_feed_setting_changes WHERE rss_feed_id = $1::uuid
        ORDER BY change_type, id DESC LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'crawls':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:crawls */
        SELECT id FROM rss_feed_crawls WHERE rss_feed_id = $1::uuid AND id > $1::uuid
        ORDER BY id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'community_list_feeds':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:communityLists */
        SELECT id FROM community_list_rss_feeds WHERE rss_feed_id = $1::uuid
        ORDER BY id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'curated_asides':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:curatedAsides */
        SELECT id FROM curated_aside_items WHERE rss_feed_id = $1::uuid
        ORDER BY id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'user_import_requests':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:userImportRequests */
        SELECT id FROM user_import_requests WHERE rss_feed_id = $1::uuid
        ORDER BY id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'feed_categories':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:feedCategories */
        SELECT category_identity_id AS id FROM rss_feed_categories WHERE rss_feed_id = $1::uuid
        ORDER BY category_identity_id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'canonical_redirects':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:canonicalRedirects */
        SELECT id FROM rss_feeds WHERE canonical_rss_feed_id = $1::uuid
        ORDER BY id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
    case 'user_import_rows':
      return (
        await query<{ id: string }>(
          `/* hardDeleteRssFeedChildPage:userImportRows */
        SELECT id FROM user_rss_feed_import_rows WHERE rss_feed_id = $1::uuid
        ORDER BY id LIMIT $2`,
          [feedId, limit],
        )
      ).rows
  }
}
