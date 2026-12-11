import { write, read, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { setTestPostClearanceStatus } from './post-clearance.mts'
import type { Money } from '@ts-shared/money'

/**
 * Insert a test experience post with structured_data fields.
 * Does not fire entity listeners — use createPost() if you need those side effects.
 */
export async function insertTestExperience(
  data: {
    title: string
    slug: string
    createdById: string
    createdAt?: Date
    vertical?: 'credit_card' | 'bank_account'
    topicId?: string
    result?: 'approved' | 'denied' | 'pending'
    creditScoreRange?: string
    creditLimit?: Money
  },
  options: { query?: TransactionQuery } = {},
): Promise<string> {
  const sha256 = `\\x${'0'.repeat(64)}`
  const id = data.createdAt ? uuidv7({ msecs: data.createdAt.getTime() }) : uuidv7()
  const vertical = data.vertical ?? 'credit_card'
  const structuredData: Record<string, unknown> = {
    vertical,
    schema_version: 1,
    currency: data.creditLimit?.currency ?? 'usd',
  }
  if (data.topicId) structuredData.topic_ids = [data.topicId]
  if (data.result) structuredData.result = data.result
  if (data.creditScoreRange) structuredData.credit_score_range = data.creditScoreRange
  if (data.creditLimit != null) structuredData.credit_limit = data.creditLimit

  const { rows: postRows } = await write<{ id: string }>(
    sql`/* insertTestExperiencePost */
    INSERT INTO posts (
      id,
      post_type,
      title,
      markdown,
      created_by_id,
      experience_template_key,
      structured_data,
      gemini_embedding_2_content_sha256,
      llm_moderation_content_sha256,
      created_via
    )
    VALUES (
      ${id},
      'experience',
      ${data.title},
      '',
      ${data.createdById},
      ${vertical},
      ${JSON.stringify(structuredData)},
      ${sha256},
      ${sha256},
      'system'
    )
    RETURNING id
  `,
    options,
  )
  const postId = postRows[0].id
  await setTestPostClearanceStatus(
    postId,
    'approved',
    data.createdById,
    undefined,
    undefined,
    options,
  )
  await write(
    sql`/* insertTestExperienceSlug */
    INSERT INTO post_slugs (post_id, slug)
    VALUES (${postId}, ${data.slug})
  `,
    options,
  )
  if (data.topicId) {
    await write(
      sql`/* insertTestExperienceTopic */
      INSERT INTO post_experience_topics (post_id, topic_id, order_index)
      VALUES (${postId}, ${data.topicId}, 0)
      ON CONFLICT (post_id, topic_id) DO NOTHING
    `,
      options,
    )
  }
  return postId
}

/**
 * Return the topic_ids linked to an experience post in post_experience_topics,
 * ordered by order_index ascending. Useful for asserting sync correctness in tests.
 */
export async function getPostExperienceTopicIds(postId: string): Promise<string[]> {
  const { rows } = await read<{ topic_id: string }>(
    sql`/* getPostExperienceTopicIds */
    SELECT topic_id
    FROM post_experience_topics
    WHERE post_id = ${postId}
    ORDER BY order_index ASC
  `,
  )
  return rows.map(r => r.topic_id)
}
