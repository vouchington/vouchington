import { listHardDeleteRssFeedNextPages } from './hard-delete-next-page.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { runWithTransaction } from '@data-stores/psql/run-with-transaction'
import { markRssFeedItemCategorySnapshotsForReconciliation } from '@services/rss-feed-items/category-snapshot-reconciliations'
import {
  uniquePublicationKeys,
  type PublicationCapturedKey,
} from '@services/post-publication/captured-keys'
import { getPostPublicationWorkLimit } from '@services/post-publication/work-limits'
import { enqueueCapturedPublicationChangeAfterCommit } from '@services/post-publication/direct-capture'

export type HardDeleteRssFeedSourcePage = {
  removed: number
  hasMore: boolean
  keys: PublicationCapturedKey[]
}

/** One committed source-association page, with publication effects registered after commit. */
export async function hardDeleteRssFeedSourcePage(
  rssFeedId: string,
  expectedCursor?: string,
  options: { query?: TransactionQuery } = {},
): Promise<HardDeleteRssFeedSourcePage> {
  const limit = getPostPublicationWorkLimit('rss_feed_hard_delete_capture_batch_size')
  return runWithTransaction(options.query, async (query: TransactionQuery) => {
    const feed = await query<{ topic_id: string }>(
      `/* hardDeleteRssFeedSourcePage:feed */
    SELECT topic_id FROM rss_feeds
    WHERE id = $1::uuid AND hard_delete_requested_at IS NOT NULL`,
      [rssFeedId],
    )
    if (feed.rows.length === 0) {
      return { removed: 0, hasMore: false, keys: [] }
    }
    if (expectedCursor !== undefined) {
      const current = (await listHardDeleteRssFeedNextPages([rssFeedId], { query }))[0]
      if (current?.phase !== 'sources' || current.cursor !== expectedCursor) {
        return { removed: 0, hasMore: false, keys: [] }
      }
    }
    const sourcePage = await query<{ rss_feed_item_id: string }>(
      `/* hardDeleteRssFeedSourcePage:candidates */
    SELECT rss_feed_item_id FROM rss_feed_item_sources
    WHERE rss_feed_id = $1::uuid
    ORDER BY rss_feed_item_id
    LIMIT $2`,
      [rssFeedId, limit],
    )
    if (
      sourcePage.rows.length === 0 ||
      (expectedCursor !== undefined && sourcePage.rows[0]?.rss_feed_item_id !== expectedCursor)
    ) {
      return { removed: 0, hasMore: false, keys: [] }
    }
    const candidateIds = sourcePage.rows.map(row => row.rss_feed_item_id)
    // Recheck the pending deletion before marking surviving associations for reconciliation.
    const sourceRows = await query<{ rss_feed_item_id: string }>(
      `/* hardDeleteRssFeedSourcePage:lockSources */
    SELECT rss_feed_item_id FROM rss_feed_item_sources
    WHERE rss_feed_id = $1::uuid AND rss_feed_item_id = ANY($2::uuid[])
    AND EXISTS (SELECT 1 FROM rss_feeds WHERE id = $1::uuid AND hard_delete_requested_at IS NOT NULL)
    ORDER BY rss_feed_item_id`,
      [rssFeedId, candidateIds],
    )
    const survivingIds = sourceRows.rows.map(row => row.rss_feed_item_id)
    // The item-owned categories remain until their existing reconciler compares all surviving
    // sources. It captures old topic/alias keys if that later removes a global category.
    await markRssFeedItemCategorySnapshotsForReconciliation(query, survivingIds)
    const deleted = await query<{ rss_feed_item_id: string }>(
      `/* hardDeleteRssFeedSourcePage:deleteSources */
    DELETE FROM rss_feed_item_sources
    WHERE rss_feed_id = $1::uuid AND rss_feed_item_id = ANY($2::uuid[])
    RETURNING rss_feed_item_id`,
      [rssFeedId, survivingIds],
    )
    const itemIds = deleted.rows.map(row => row.rss_feed_item_id).toSorted()
    if (itemIds.length === 0) return { removed: 0, hasMore: false, keys: [] }
    const linkedPosts = await query<{ post_id: string }>(
      `/* hardDeleteRssFeedSourcePage:storyPosts */
      SELECT story_post.post_id
      FROM rss_feed_items item
      JOIN story_posts story_post ON story_post.story_id = item.story_id
      WHERE item.id = ANY($1::uuid[])
      ORDER BY story_post.post_id`,
      [itemIds],
    )
    const keys = uniquePublicationKeys([
      ...itemIds.map(uuidValue => ({ kind: 'impact_rss_feed_item' as const, uuidValue })),
      ...linkedPosts.rows.map(row => ({ kind: 'impact_post' as const, uuidValue: row.post_id })),
    ])
    enqueueCapturedPublicationChangeAfterCommit(query, {
      scope: { type: 'rss_feed', rssFeedId },
      reason: 'rss_feed_source_changed',
      scopeStart: false,
      keys,
    })
    return { removed: itemIds.length, hasMore: sourcePage.rows.length === limit, keys }
  })
}
