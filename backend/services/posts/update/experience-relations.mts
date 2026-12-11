import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { POST_CONTENT_LIMITS_MAX_VALUES } from '@services/post-content-limits'
import sql from 'sql-template-strings'
import { insertPostExperienceTopics } from '../experience-topics.mts'
import type { Post, UpdatePostChanges } from '../types.mts'

export async function syncPostExperienceTopicsInTransaction(
  post: Post,
  changes: UpdatePostChanges,
  options: QueryOptions,
) {
  if (changes.structured_data === undefined || post.post_type !== 'experience') return

  const newTopicIds = (changes.structured_data as { topic_ids: string[] }).topic_ids
  await write(
    sql`/* updatePost:syncExperienceTopics */
      DELETE FROM post_experience_topics
      WHERE post_id = ${post.id} AND topic_id IN (
        SELECT topic_id FROM post_experience_topics
        WHERE post_id = ${post.id} AND topic_id <> ALL(${newTopicIds}::uuid[])
        ORDER BY topic_id
        LIMIT ${POST_CONTENT_LIMITS_MAX_VALUES.experience_topic_ids_max_items}
      )`,
    options,
  )
  await insertPostExperienceTopics(post.id, newTopicIds, options)
}
