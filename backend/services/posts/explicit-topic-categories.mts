import { withTransactionOptions, write } from '@data-stores/psql'
import { MAX_MANUAL_TAGS } from '@services/tag-limits'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import type { CreatePostUpdates } from './types.mts'
import sql from 'sql-template-strings'

export async function syncPostExplicitTopicCategoriesInTransaction(
  postId: string,
  categories: CreatePostUpdates['categories'],
  options: QueryOptions & { isNewPost?: boolean },
): Promise<string[]> {
  if (categories === undefined) return []
  const topicIds = getExplicitTopicCategoryIds(categories)
  const run = async (query: TransactionQuery) => {
    if (!options.isNewPost) {
      await write(
        sql`/* syncPostExplicitTopicCategoriesInTransaction.clear */
      DELETE FROM post_explicit_topic_categories
      WHERE post_id = ${postId} AND topic_id IN (
        SELECT topic_id FROM post_explicit_topic_categories
        WHERE post_id = ${postId} AND topic_id <> ALL(${topicIds}::uuid[])
        ORDER BY topic_id
        LIMIT ${MAX_MANUAL_TAGS}
      )`,
        { query },
      )
    }
    if (topicIds.length === 0) return
    await write(
      sql`/* syncPostExplicitTopicCategoriesInTransaction.insert */
      INSERT INTO post_explicit_topic_categories (post_id, topic_id)
      SELECT ${postId}, topic_id
      FROM UNNEST(${topicIds}::uuid[]) AS input(topic_id)
      ORDER BY topic_id ASC NULLS LAST
      ON CONFLICT (post_id, topic_id) DO NOTHING`,
      { query },
    )
  }
  await withTransactionOptions(options, run)
  return topicIds
}

function getExplicitTopicCategoryIds(
  categories: NonNullable<CreatePostUpdates['categories']>,
): string[] {
  return [
    ...new Set(
      categories.flatMap(category => (category.type === 'topic' ? [category.topic_id] : [])),
    ),
  ]
}
