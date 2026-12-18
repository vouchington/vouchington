import { createAsyncGeneratorFromCursor, write } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { getStoriesWorkLimit } from './work-limits.mts'

export async function readPriorStoryPostCategoryTopicIds(
  postId: string,
  query: TransactionQuery,
): Promise<string[]> {
  const priorTopicIds: string[] = []
  for await (const row of createAsyncGeneratorFromCursor<{ object_id: string }>(
    sql`/* refreshStoryPostForStory:priorTopics */
      SELECT object_id
      FROM relation__post__category__topic
      WHERE subject_id = ${postId}
        AND deleted_at IS NULL
      ORDER BY object_id ASC
    `,
    { client: query.client, batchSize: getStoriesWorkLimit('crawl_effect_page_size') },
  )) {
    priorTopicIds.push(row.object_id)
  }
  return priorTopicIds
}

export async function pruneStoryPostCategoryTopics(
  postId: string,
  topicIds: readonly string[],
  deletedById: string,
  options: QueryOptions,
): Promise<void> {
  const pageSize = getStoriesWorkLimit('crawl_effect_page_size')
  while (true) {
    // oxlint-disable no-await-in-loop -- bounded batch UPDATE drains removed category topics for this story post
    // no-mistakes-disable-next-line query-reached-per-item: batched soft-delete of removed category topics in DynamicConfig crawl_effect_page_size pages (hard max 1000)
    const { rowCount } = await write(
      sql`/* refreshStoryPostForStory:pruneTopics */
        WITH target AS (
          SELECT subject_id, object_id
          FROM relation__post__category__topic
          WHERE subject_id = ${postId}
            AND deleted_at IS NULL
            AND (${topicIds.length} = 0 OR object_id != ALL(${topicIds}::uuid[]))
          ORDER BY subject_id, object_id
          LIMIT ${pageSize}
        )
        UPDATE relation__post__category__topic relation
        SET deleted_at = CURRENT_TIMESTAMP, deleted_by_id = ${deletedById}
        FROM target
        WHERE relation.subject_id = target.subject_id
          AND relation.object_id = target.object_id
      `,
      options,
    )
    // oxlint-enable no-await-in-loop
    if ((rowCount ?? 0) < pageSize) break
  }
}

export async function readStoryTopicIds(
  query: TransactionQuery,
  storyId: string,
): Promise<string[]> {
  const { rows } = await query<{ topic_ids: string[] | null }>(
    sql`/* refreshStoryPostForStory */
    SELECT
      ARRAY_AGG(DISTINCT c.topic_id) FILTER (WHERE c.topic_id IS NOT NULL) AS topic_ids
    FROM rss_feed_items rfi
    LEFT JOIN rss_feed_item_categories c
      ON c.rss_feed_item_id = rfi.id
      AND c.topic_id IS NOT NULL
    WHERE rfi.story_id = ${storyId}
      AND rfi.deleted_at IS NULL
  `,
  )

  return rows[0]?.topic_ids ?? []
}
