import { runWithTransaction, write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import { registerRssCategoryIdentities } from '@services/rss-feed-items/category-identities'
import { resolveRssFeedCategoryTopics } from './category-topic-resolution.mts'

export async function upsertRssFeedCategoriesChunk(
  rssFeedId: string,
  categories: string[],
  options: { query?: TransactionQuery } = {},
): Promise<void> {
  // ast-grep-ignore: no-three-sequential-awaits -- category identities must exist before topic resolution, and the category write follows the topic recheck.
  await registerRssCategoryIdentities(categories, options.query ?? write)
  const resolved = await resolveRssFeedCategoryTopics(rssFeedId, categories, options.query)
  await runWithTransaction(options.query, async (query: TransactionQuery) => {
    const { rows: feeds } = await query<{ id: string }>(
      `/* upsertRssFeedCategories:lockFeed */
        SELECT id FROM rss_feeds WHERE id = $1::uuid
          AND hard_delete_requested_at IS NULL`,
      [rssFeedId],
    )
    if (feeds.length === 0) throw createHttpError(409, 'RSS feed is being deleted')
    // Keep the capture name stable. Distinguish an absent mapping from an unmapped row.
    const existing = await query<{ category_identity_id: string }>(
      sql`/* upsertRssFeedCategories:lockExisting */
          SELECT category_identity_id FROM rss_feed_categories
          WHERE rss_feed_id = ${rssFeedId}
            AND category_identity_id = ANY(${resolved.map(row => row.category_identity_id)}::uuid[])
          ORDER BY category_identity_id`,
    )
    const current = await resolveRssFeedCategoryTopics(rssFeedId, categories, query)
    if (JSON.stringify(current) !== JSON.stringify(resolved))
      throw createHttpError(409, 'RSS feed category topics changed before the category write')
    const existingIds = new Set(existing.rows.map(row => row.category_identity_id))
    const result = await write<{
      category_identity_id: string
      prior_id: string | null
      prior_topic: string | null
    }>(
      sql`/* upsertRssFeedCategories */
          INSERT INTO rss_feed_categories (rss_feed_id, category_identity_id, topic_id)
          SELECT ${rssFeedId}::uuid AS rss_feed_id, input.category_identity_id, input.topic_id
          FROM UNNEST(
            ${resolved.map(row => row.category_identity_id)}::uuid[],
            ${resolved.map(row => row.topic_id)}::uuid[]
          ) AS input(category_identity_id, topic_id)
          ORDER BY rss_feed_id ASC NULLS LAST, input.category_identity_id ASC NULLS LAST
          ON CONFLICT (rss_feed_id, category_identity_id) DO UPDATE
            SET topic_id = EXCLUDED.topic_id
          RETURNING category_identity_id, old.category_identity_id AS prior_id, old.topic_id AS prior_topic`,
      { query },
    )
    const previous = new Map(resolved.map(row => [row.category_identity_id, row.previous_topic_id]))
    if (
      result.rows.some(
        row =>
          existingIds.has(row.category_identity_id) !== (row.prior_id !== null) ||
          previous.get(row.category_identity_id) !== row.prior_topic,
      )
    )
      throw createHttpError(409, 'RSS feed category topics changed during the category write')
  })
}
