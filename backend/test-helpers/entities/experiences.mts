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
    subjectIndividualId?: string | null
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
      ${sha256},
      ${sha256},
      'system'
    )
    RETURNING id
  `,
    options,
  )
  const postId = postRows[0].id
  await insertTestExperienceDetails(postId, vertical, structuredData, {
    ...options,
    subjectIndividualId: data.subjectIndividualId,
  })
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

export async function insertTestExperienceDetails(
  postId: string,
  templateKey: string | null,
  input: unknown,
  options: { query?: TransactionQuery; subjectIndividualId?: string | null } = {},
): Promise<void> {
  const {
    result,
    topic_ids,
    vertical: _vertical,
    schema_version: _schemaVersion,
    credit_score_range,
    credit_limit,
    bonus_requirements,
    application_date,
    occurred_precision,
    outcome_text,
    ...details
  } = (input ?? {}) as Record<string, unknown>
  const credit = credit_limit as Money | undefined
  const { subjectIndividualId = null } = options
  await write(
    sql`/* insertTestExperienceDetails */
    WITH inserted AS (
      INSERT INTO experiences (
        post_id, template_key, outcome, outcome_text, occurred_on, occurred_precision,
        subject_individual_id, details
      )
      VALUES (${postId}, ${templateKey}, ${result ?? (templateKey === null ? null : 'approved')},
        ${outcome_text ?? null}, ${application_date ?? null},
        ${application_date == null ? null : (occurred_precision ?? 'day')}, ${subjectIndividualId},
        ${JSON.stringify(details)}::jsonb)
      RETURNING post_id
    ), tags AS (
      INSERT INTO post_experience_topics (post_id, topic_id, order_index)
      SELECT inserted.post_id, tag.topic_id, tag.ordinality - 1
      FROM inserted CROSS JOIN UNNEST(${topic_ids ?? []}::uuid[]) WITH ORDINALITY AS tag(topic_id, ordinality)
    ), score AS (
      INSERT INTO financial_experiences (post_id, credit_score_range)
      SELECT post_id, ${credit_score_range ?? null}::experience_credit_score_ranges FROM inserted
      WHERE ${credit_score_range ?? null}::experience_credit_score_ranges IS NOT NULL
    ), card AS (
      INSERT INTO credit_card_experiences (post_id, credit_limit_minor_units, credit_limit_currency_code)
      SELECT post_id, ${credit?.amount ?? null}::bigint, ${credit?.currency ?? null}::currency_codes
      FROM inserted WHERE ${credit?.amount ?? null}::bigint IS NOT NULL
    )
    INSERT INTO bank_account_experiences (post_id, bonus_requirements)
    SELECT post_id, ${bonus_requirements ?? null}::text FROM inserted
    WHERE ${bonus_requirements ?? null}::text IS NOT NULL
  `,
    options,
  )
}

export async function readTestExperienceRow(postId: string) {
  const { rows } = await read(
    `/* readTestExperienceRow */
      SELECT template_key, outcome, occurred_on::text, occurred_precision, details
      FROM experiences WHERE post_id = $1`,
    [postId],
  )
  return rows[0]
}

/** Recreate a migrated report whose original attempt and date were unknown. */
export async function clearTestExperienceDateAndAttempt(postId: string): Promise<void> {
  await write(
    `/* clearTestExperienceDateAndAttempt */ UPDATE experiences
      SET attempt_key = NULL, occurred_on = NULL, occurred_precision = NULL WHERE post_id = $1::uuid`,
    [postId],
  )
}
