import { write, type QueryExecutor } from '@data-stores/psql'
import {
  FIRST_CATEGORY_OWNER_CURSOR,
  listLiveTopicMergeCategoryOwnersPage,
} from './live-topic-merge-category-pages.mts'
import { getPostPublicationWorkLimit } from './work-limits.mts'

const MIN_UUID = '00000000-0000-0000-0000-000000000000'
type IdPage = { ids: string[]; cursor: string | null; topicIds?: string[] }

/** Every branch uses a topic-first keyset index and reads at most one configured page. */
export async function listLiveTopicMergePostsPage(
  topicId: string,
  after: string | null,
): Promise<IdPage> {
  const limit = getPostPublicationWorkLimit('capture_batch_size')
  const { rows } = await write<{ id: string }>(
    `/* listLiveTopicMergePostsPage */
    WITH candidates AS MATERIALIZED (
      (SELECT post_id AS id FROM post_data_point_topics
        WHERE topic_id = $1::uuid AND post_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY post_id LIMIT $3)
      UNION ALL (SELECT post_id FROM post_explicit_topic_categories
        WHERE topic_id = $1::uuid AND post_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY post_id LIMIT $3)
      UNION ALL (SELECT post_id FROM post_review_topic_ratings
        WHERE topic_id = $1::uuid AND post_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY post_id LIMIT $3)
      UNION ALL (SELECT post_id FROM post_topic_recommendations
        WHERE created_topic_id = $1::uuid AND post_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY post_id LIMIT $3)
      UNION ALL (SELECT subject_id FROM relation__post__category__topic
        WHERE object_id = $1::uuid AND subject_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY subject_id LIMIT $3)
      UNION ALL (SELECT subject_id FROM relation__post__mentioned__topic
        WHERE object_id = $1::uuid AND subject_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY subject_id LIMIT $3)
      UNION ALL (SELECT object_id FROM relation__topic__related__post
        WHERE subject_id = $1::uuid AND object_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY object_id LIMIT $3)
      UNION ALL (SELECT object_id FROM relation__topic__mentioned__post
        WHERE subject_id = $1::uuid AND object_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY object_id LIMIT $3)
      UNION ALL (SELECT object_id FROM relation__topic__faq__post
        WHERE subject_id = $1::uuid AND object_id > COALESCE($2::uuid, $4::uuid)
        ORDER BY object_id LIMIT $3)
    )
    SELECT DISTINCT id FROM candidates ORDER BY id LIMIT $3`,
    [topicId, after, limit, MIN_UUID],
  )
  return page(rows, limit)
}

/** Direct feeds and raw category tuples have independent, bounded phases. */
export async function listLiveTopicMergeFeedsPage(
  topicId: string,
  after: string | null,
): Promise<IdPage> {
  if (after?.startsWith('[')) return listLiveTopicMergeCategoryOwnersPage('feed', topicId, after)
  const limit = getPostPublicationWorkLimit('capture_batch_size')
  const { rows } = await write<{ id: string }>(
    `/* listLiveTopicMergeFeedsPage */
    SELECT id FROM rss_feeds WHERE topic_id = $1::uuid
      AND deleted_at IS NULL AND id > COALESCE($2::uuid, $4::uuid)
    ORDER BY id LIMIT $3`,
    [topicId, after, limit, MIN_UUID],
  )
  return {
    ids: rows.map(row => row.id),
    cursor: rows.length === limit ? rows.at(-1)!.id : FIRST_CATEGORY_OWNER_CURSOR,
  }
}

/** Direct item relations precede raw category tuples; duplicates cannot imply EOF. */
export async function listLiveTopicMergeItemsPage(
  topicId: string,
  after: string | null,
): Promise<IdPage> {
  if (after?.startsWith('[')) return listLiveTopicMergeCategoryOwnersPage('item', topicId, after)
  const limit = getPostPublicationWorkLimit('capture_batch_size')
  const { rows } = await write<{ id: string }>(
    `/* listLiveTopicMergeItemsPage */
    SELECT subject_id AS id FROM relation__rss_feed_item__category__topic
    WHERE object_id = $1::uuid AND subject_id > COALESCE($2::uuid, $4::uuid)
    ORDER BY subject_id LIMIT $3`,
    [topicId, after, limit, MIN_UUID],
  )
  return {
    ids: rows.map(row => row.id),
    cursor: rows.length === limit ? rows.at(-1)!.id : FIRST_CATEGORY_OWNER_CURSOR,
  }
}

/** One item's source feeds are paged from the live feed set in source-id order. */
export async function listLiveItemSourceFeedsPage(
  itemId: string,
  after: string | null,
  includeDeleted = false,
  { query = write }: { query?: QueryExecutor } = {},
): Promise<IdPage> {
  const limit = getPostPublicationWorkLimit('capture_batch_size')
  const { rows } = await query<{
    id: string
    feed_context: { is_live: boolean; topic_id: string } | null
  }>(
    `/* listLiveItemSourceFeedsPage */
    SELECT source.rss_feed_id AS id,
      (SELECT jsonb_build_object('is_live', feed.deleted_at IS NULL, 'topic_id', feed.topic_id)
       FROM rss_feeds feed WHERE feed.id = source.rss_feed_id) AS feed_context
    FROM rss_feed_item_sources source
    WHERE source.rss_feed_item_id = $1::uuid
      AND source.rss_feed_id > COALESCE($2::uuid, $4::uuid)
    ORDER BY source.rss_feed_id LIMIT $3 + 1`,
    [itemId, after, limit, MIN_UUID],
  )
  const pageRows = rows.slice(0, limit)
  return {
    ids: pageRows.flatMap(row =>
      row.feed_context && (includeDeleted || row.feed_context.is_live) ? [row.id] : [],
    ),
    ...(includeDeleted
      ? {
          topicIds: [
            ...new Set(
              pageRows.flatMap(row => (row.feed_context ? [row.feed_context.topic_id] : [])),
            ),
          ],
        }
      : {}),
    cursor: rows.length > limit ? pageRows.at(-1)!.id : null,
  }
}

function page(rows: Array<{ id: string }>, limit: number): IdPage {
  return { ids: rows.map(row => row.id), cursor: rows.length === limit ? rows.at(-1)!.id : null }
}
