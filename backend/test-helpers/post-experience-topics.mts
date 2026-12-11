import { write } from '@data-stores/psql'

/** Topic ids stored for one experience post, in stored order. */
export async function getPostExperienceTopicIdsForTest(postId: string): Promise<string[]> {
  const { rows } = await write<{ topic_id: string }>(
    `/* getPostExperienceTopicIdsForTest */
    SELECT topic_id FROM post_experience_topics WHERE post_id = $1::uuid ORDER BY order_index`,
    [postId],
  )
  return rows.map(row => row.topic_id)
}
