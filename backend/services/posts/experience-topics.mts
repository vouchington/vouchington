import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

/**
 * Write experience topics inside the post transaction. Retained topics keep their creation time.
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
      ) AS t(topic_id, order_index)
      ORDER BY topic_id ASC NULLS LAST
      ON CONFLICT (post_id, topic_id) DO UPDATE SET order_index = EXCLUDED.order_index
      WHERE post_experience_topics.order_index IS DISTINCT FROM EXCLUDED.order_index`,
    options,
  )
}
