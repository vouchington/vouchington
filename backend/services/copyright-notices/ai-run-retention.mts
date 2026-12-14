import { beginTransaction, write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

const AI_RUN_TABLES = {
  appeal_recommendation: 'copyright_notice_appeal_recommendations',
  submission_guidance: 'copyright_notice_submission_guidance',
  email_intake_recommendation: 'copyright_notice_email_intake_recommendation_identities',
} as const

export type CopyrightAiRunKind = keyof typeof AI_RUN_TABLES

export const COPYRIGHT_AI_RUN_KINDS = Object.keys(AI_RUN_TABLES) as CopyrightAiRunKind[]

/**
 * Deletes at most `batchSize` runs of one kind whose id is older than `cutoffId`. Returns the
 * number of rows deleted.
 */
export async function deleteExpiredCopyrightAiRunBatch(
  kind: CopyrightAiRunKind,
  cutoffId: string,
  batchSize: number,
  options: QueryOptions = {},
): Promise<number> {
  if (options.query) return deleteBatch(kind, cutoffId, batchSize, options)
  await using transaction = await beginTransaction()
  const deleted = await deleteBatch(kind, cutoffId, batchSize, { query: transaction })
  await transaction.commit()
  return deleted
}

async function deleteBatch(
  kind: CopyrightAiRunKind,
  cutoffId: string,
  batchSize: number,
  options: QueryOptions,
): Promise<number> {
  const table = AI_RUN_TABLES[kind]
  await write(
    sql`/* enableCopyrightAiRunRetention */ SET LOCAL app.copyright_operational_retention = 'on'`,
    options,
  )
  const query = sql`/* deleteOldCopyrightAiRunBatch */
    WITH candidates AS (
      SELECT id FROM `.append(table).append(sql`
      WHERE id < ${cutoffId}::uuid AND input_sha256 IS NULL
      ORDER BY id LIMIT ${batchSize}
    )
    DELETE FROM `)
  query.append(table)
  query.append(sql` AS run
    WHERE run.id = ANY(ARRAY(SELECT id FROM candidates)) AND run.input_sha256 IS NULL
      AND run.id < ${cutoffId}::uuid
    RETURNING run.id`)
  const { rowCount } = await write(query, options)
  return rowCount ?? 0
}
