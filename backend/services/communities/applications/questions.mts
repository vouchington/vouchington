import {
  beginTransaction,
  read,
  write,
  withPrimaryReads,
  type TransactionQuery,
} from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { createCodedError } from '@vouchington/sentry'
import { COMMUNITY_APPLICATION_QUESTIONS_CHANGED } from '@modules/on-error/error-codes'
import type { CommunityApplicationQuestion } from '../types.mts'
import {
  assertApplicationQuestionInputs,
  type ApplicationQuestionInput,
} from './question-input.mts'
import { COMMUNITY_APPLICATION_LIMIT_MAX_VALUES } from './question-limits.mts'

// The partial unique index on (community_id, order_index) for live rows plus the order_index
// CHECK (0 to 999) keep a community at or below this many live questions.
const QUESTION_ROWS_MAX = COMMUNITY_APPLICATION_LIMIT_MAX_VALUES.questions_per_community

export type { ApplicationQuestionInput }

export async function getApplicationQuestions(
  communityId: string,
  options?: QueryOptions,
): Promise<CommunityApplicationQuestion[]> {
  const { rows } = await read(applicationQuestionsStatement(communityId), options)
  return rows as CommunityApplicationQuestion[]
}

export function applicationQuestionIdsMatch(communityId: string, questionIds: string[]) {
  return sql`ARRAY(
    SELECT id FROM community_application_questions
    WHERE community_id = ${communityId} AND deleted_at IS NULL
    ORDER BY order_index ASC
    LIMIT ${QUESTION_ROWS_MAX}
  ) = ${questionIds}::uuid[]`
}

function applicationQuestionsStatement(communityId: string) {
  return sql`/* getApplicationQuestions */
    SELECT id, community_id, question, field_type, options, order_index, is_required, created_at, deleted_at
    FROM community_application_questions
    WHERE community_id = ${communityId}
      AND deleted_at IS NULL
    ORDER BY order_index ASC
    LIMIT ${QUESTION_ROWS_MAX}`
}

type ApplicationForm = { revision: string; questions: CommunityApplicationQuestion[] }

// One statement keeps the revision and ordered rows on the same snapshot, even after a clear.
export async function getApplicationForm(
  communityId: string,
  source: 'primary' | 'replica' = 'primary',
): Promise<ApplicationForm> {
  const load = () =>
    read(sql`/* getApplicationForm */
    SELECT c.application_form_revision AS revision, q.id, q.community_id, q.question, q.field_type,
      q.options, q.order_index, q.is_required, q.created_at, q.deleted_at
    FROM communities c
    LEFT JOIN community_application_questions q ON q.community_id = c.id AND q.deleted_at IS NULL
    WHERE c.id = ${communityId} AND c.deleted_at IS NULL
    ORDER BY q.order_index ASC LIMIT ${QUESTION_ROWS_MAX}`)
  const { rows } = await (source === 'primary' ? withPrimaryReads(load) : load())
  const form = rows as (CommunityApplicationQuestion & { revision: string })[]
  const first = form[0]
  assert(first, 404, 'Community not found')
  return {
    revision: first.revision,
    questions: form.flatMap(({ revision: _revision, ...question }) =>
      question.id ? [question] : [],
    ),
  }
}

export async function setApplicationQuestions(
  currentUserId: string,
  communityId: string,
  expectedRevision: string,
  inputs: ApplicationQuestionInput[],
  { query }: { query?: TransactionQuery } = {},
): Promise<ApplicationForm> {
  assert(
    typeof expectedRevision === 'string' && isUUID(expectedRevision),
    422,
    'Invalid form revision',
  )
  if (!query) {
    await using transaction = await beginTransaction()
    const saved = await setApplicationQuestions(
      currentUserId,
      communityId,
      expectedRevision,
      inputs,
      { query: transaction },
    )
    await transaction.commit()
    return saved
  }

  // lock-reason: prevents: retiring rows from a newer form; writer: concurrent setApplicationQuestions or community archive.
  const {
    rows: [community],
  } = await query<{ archived_at: Date | null; revision: string }>(sql`/* lockApplicationForm */
    SELECT archived_at, application_form_revision AS revision FROM communities
    WHERE id = ${communityId} AND deleted_at IS NULL FOR NO KEY UPDATE`)
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 403, 'Community is archived')
  // lock-reason: prevents: losing authority between the role check and commit; writer: ownership transfer or member removal.
  const { rowCount } = await query(sql`/* lockApplicationFormOwner */
    SELECT id FROM community_members WHERE community_id = ${communityId}
      AND user_id = ${currentUserId} AND removed_at IS NULL AND role = 'owner' FOR SHARE`)
  assert(rowCount, 403, 'Only owners can set application questions')
  if (community.revision !== expectedRevision) {
    throw createCodedError(
      409,
      'Community application questions changed',
      COMMUNITY_APPLICATION_QUESTIONS_CHANGED,
    )
  }
  const questions = inputs.map(input => ({
    ...input,
    question: input.question?.trim() ?? '',
    options: Array.isArray(input.options)
      ? input.options.map(label => (typeof label === 'string' ? label.trim() : label))
      : input.options,
  }))
  assertApplicationQuestionInputs(questions)

  const saved = await replaceQuestions(communityId, questions, { query })
  const {
    rows: [updated],
  } = await query<{ revision: string }>(sql`/* advanceApplicationForm */
    UPDATE communities SET application_form_revision = uuidv7()
    WHERE id = ${communityId} RETURNING application_form_revision AS revision`)
  assert(updated, 404, 'Community not found')
  return { revision: updated.revision, questions: saved }
}

async function replaceQuestions(
  communityId: string,
  questions: ApplicationQuestionInput[],
  options: QueryOptions,
): Promise<CommunityApplicationQuestion[]> {
  if (questions.length === 0) {
    await write(
      sql`/* setApplicationQuestions:clear */
      UPDATE community_application_questions
      SET deleted_at = CURRENT_TIMESTAMP
      WHERE community_id = ${communityId}
        AND deleted_at IS NULL
      `,
      options,
    )
    return []
  }
  // One statement replaces the form. The insert reads the soft-delete's row count through `gate`,
  // so the old rows are retired before the first new one is checked against the unique order index.
  const { rows } = await write(
    sql`/* setApplicationQuestions */
      WITH retired AS (
        UPDATE community_application_questions
        SET deleted_at = CURRENT_TIMESTAMP
        WHERE community_id = ${communityId}
          AND deleted_at IS NULL
        RETURNING id
      ), gate AS MATERIALIZED (
        SELECT COUNT(*) AS retired_count FROM retired
      )
      INSERT INTO community_application_questions (
        community_id, question, field_type, options, order_index, is_required
      )
      SELECT ${communityId}, t.question, t.field_type, t.options::jsonb, t.order_index, t.is_required
      FROM UNNEST(
        ${questions.map(q => q.question)}::text[],
        ${questions.map(q => q.field_type)}::community_application_question_field_types[],
        ${questions.map(q => (q.options ? JSON.stringify(q.options) : null))}::jsonb[],
        ${questions.map((_, i) => i)}::smallint[],
        ${questions.map(q => q.is_required ?? true)}::boolean[]
      ) AS t(question, field_type, options, order_index, is_required)
      CROSS JOIN gate
      RETURNING id, community_id, question, field_type, options, order_index, is_required,
        created_at, deleted_at
      `,
    options,
  )
  return (rows as CommunityApplicationQuestion[]).toSorted((a, b) => a.order_index - b.order_index)
}
