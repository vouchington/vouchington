import { read } from '@data-stores/psql'
import type { PostExperienceFacts } from '@voucha/types/entities/experience'
import sql from 'sql-template-strings'

export async function getPostExperienceFacts(postIds: string[]) {
  if (postIds.length === 0) return {}
  const { rows } = await read<PostExperienceFacts & { post_id: string }>(
    sql`/* getPostExperienceFacts */
      SELECT post_id, outcome, outcome_text, occurred_on::text, occurred_precision
      FROM experiences
      WHERE post_id = ANY(${postIds}::uuid[])`,
  )
  return Object.fromEntries(rows.map(({ post_id, ...facts }) => [post_id, facts]))
}
