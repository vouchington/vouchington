import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

/**
 * Insert rows into post_experience_topics for an experience post.
 * Must be called inside a transaction (pass `{ query }` as options).
 * For updates, call `DELETE FROM post_experience_topics WHERE post_id = $id`
 * before calling this function to replace the existing rows.
 */
export async function insertPostExperienceTopics(
  postId: string,
  topicIds: string[],
  options: QueryOptions,
): Promise<void> {
  await write(
    sql`/* insertPostExperienceTopics */
      INSERT INTO post_experience_topics (post_id, topic_id, order_index)
      SELECT ${postId}, topic_id, order_index
      FROM UNNEST(
        ${topicIds}::uuid[],
        ${topicIds.map((_, i) => i)}::int[]
      ) AS t(topic_id, order_index)`,
    options,
  )
}
