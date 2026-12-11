import { write, type QueryOptions } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function setTopicExperienceFacet(
  topicId: string,
  templateKey: string | null,
  options: QueryOptions,
): Promise<void> {
  if (templateKey === null) {
    await write(
      sql`/* setTopicExperienceFacet:clear */
      DELETE FROM experience_topics WHERE topic_id = ${topicId}
    `,
      options,
    )
    return
  }
  assert(typeof templateKey === 'string', 422, 'Invalid experience_template_key')
  const { rowCount } = await write(
    sql`/* setTopicExperienceFacet */
    INSERT INTO experience_topics (topic_id, template_key)
    SELECT ${topicId}, candidate
    FROM unnest(enum_range(NULL::experience_template_keys)) candidate
    WHERE candidate::text = ${templateKey}
    ON CONFLICT (topic_id) DO UPDATE SET template_key = EXCLUDED.template_key
  `,
    options,
  )
  assert(rowCount === 1, 422, 'Unknown experience_template_key')
}
