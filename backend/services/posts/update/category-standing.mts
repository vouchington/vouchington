import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'

export async function getPostCategoryStandingCount(
  postId: string,
  options?: QueryOptions,
): Promise<number> {
  // Each topic table is unique by (post_id, topic_id). Count a shared topic only on the explicit side.
  const { rows } = await read<{ count: number }>(
    `/* getPostCategoryStandingCount */
      SELECT (
        (SELECT COUNT(DISTINCT aliases.alias)
         FROM post_topic_alias_sources source
         JOIN topic_aliases aliases ON aliases.id = source.topic_alias_id
         WHERE source.post_id = $1::uuid) +
        (SELECT COUNT(*) FROM post_explicit_topic_categories explicit
         WHERE explicit.post_id = $1::uuid) +
        (SELECT COUNT(*) FROM post_experience_topics structured
         WHERE structured.post_id = $1::uuid
           AND NOT EXISTS (
             SELECT 1 FROM post_explicit_topic_categories explicit
             WHERE explicit.post_id = $1::uuid AND explicit.topic_id = structured.topic_id
           ))
      )::integer AS count`,
    [postId],
    options,
  )
  return rows[0]!.count
}
