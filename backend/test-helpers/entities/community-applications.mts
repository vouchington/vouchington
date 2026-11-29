import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import type { CommunityApplication } from '@voucha/types/entities/community'

type InsertTestCommunityApplicationOptions = {
  communityId: string
  userId: string
  /** Answers keyed by an existing question id of the community; each key becomes an answer row. */
  answers?: Record<string, unknown>
  message?: string | null
  createdAt?: Date
}

export async function insertTestCommunityApplication(
  options: InsertTestCommunityApplicationOptions,
): Promise<CommunityApplication> {
  const answers = options.answers ?? {}
  const id = options.createdAt ? uuidv7({ msecs: options.createdAt.getTime() }) : null
  const { rows } = await write(
    sql`/* insertTestCommunityApplication */
    WITH created AS (
      INSERT INTO community_applications (id, community_id, user_id, message, created_via)
      VALUES (COALESCE(${id}::uuid, uuidv7()), ${options.communityId}, ${options.userId}, ${options.message ?? null}, 'system')
      RETURNING id, community_id, user_id, message, reviewed_at, reviewed_by_id,
        approved_at, rejected_at, rejection_reason, created_at
    ), inserted AS (
      INSERT INTO community_application_answers (application_id, community_id, question_id, value)
      SELECT created.id, created.community_id, answer.key::uuid, answer.value
      FROM created
      CROSS JOIN LATERAL jsonb_each(${JSON.stringify(answers)}::jsonb) AS answer
    )
    SELECT * FROM created
    `,
  )
  const row = rows[0] as Omit<CommunityApplication, '__entity_type' | 'answers'>
  return {
    __entity_type: 'community_application',
    ...row,
    answers,
  }
}

/** Stored answer rows of an application, ordered by question id; `value` is the raw JSON. */
export async function listTestCommunityApplicationAnswers(
  applicationId: string,
): Promise<{ question_id: string; value: unknown }[]> {
  const { rows } = await read(
    sql`/* listTestCommunityApplicationAnswers */
    SELECT question_id, value FROM community_application_answers
    WHERE application_id = ${applicationId}
    ORDER BY question_id
    `,
  )
  return rows as { question_id: string; value: unknown }[]
}

export async function deleteTestCommunityApplication(applicationId: string): Promise<void> {
  await write(sql`/* deleteTestCommunityApplication */
    DELETE FROM community_applications WHERE id = ${applicationId}
  `)
}
