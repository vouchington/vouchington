import { read, withPrimaryReads, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Idempotent batch admission: maps each receipt to its new run or its existing active run; a receipt that is erased or already has its recommendation is absent, so a replayed SES job never buys a second model call. */
export async function admitCopyrightEmailRecommendationRuns(
  intakeIds: readonly string[],
): Promise<Map<string, string>> {
  const runs = new Map<string, string>()
  if (intakeIds.length === 0) return runs
  const { rows } = await write<{
    id: string
    subject_id: string
  }>(sql`/* admitCopyrightEmailRecommendationRuns */
    INSERT INTO copyright_notice_email_intake_recommendation_identities (copyright_notice_email_intake_id)
    SELECT intake.id FROM copyright_notice_email_intakes intake
    WHERE intake.id = ANY(${intakeIds}::uuid[]) AND intake.erased_at IS NULL
      AND intake.raw_storage_object_id IS NOT NULL AND intake.is_awaiting_review
      AND intake.recommendation_completed_at IS NULL
    ORDER BY intake.id ASC NULLS LAST
    ON CONFLICT (copyright_notice_email_intake_id)
      WHERE completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL DO NOTHING
    RETURNING id, copyright_notice_email_intake_id AS subject_id`)
  for (const row of rows) runs.set(row.subject_id, row.id)
  const existing = intakeIds.filter(id => !runs.has(id))
  if (existing.length === 0) return runs
  const { rows: active } = await withPrimaryReads(() =>
    read<{ id: string; subject_id: string }>(sql`/* getActiveCopyrightEmailRecommendationRuns */
      SELECT id, copyright_notice_email_intake_id AS subject_id FROM copyright_notice_email_intake_recommendation_identities
      WHERE copyright_notice_email_intake_id = ANY(${existing}::uuid[])
        AND completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL
        AND EXISTS (SELECT 1 FROM copyright_notice_email_intakes intake
          WHERE intake.id = copyright_notice_email_intake_id
            AND intake.erased_at IS NULL AND intake.is_awaiting_review)`),
  )
  for (const row of active) runs.set(row.subject_id, row.id)
  return runs
}

export async function admitCopyrightEmailRecommendationRun(
  intakeId: string,
): Promise<string | null> {
  return (await admitCopyrightEmailRecommendationRuns([intakeId])).get(intakeId) ?? null
}

export async function isCopyrightEmailRecommendationRunActive(runId: string): Promise<boolean> {
  const { rows } = await withPrimaryReads(() =>
    read<{ exists: boolean }>(sql`/* isCopyrightEmailRecommendationRunActive */
      SELECT EXISTS (
        SELECT 1 FROM copyright_notice_email_intake_recommendation_identities
        WHERE id = ${runId} AND completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL
      ) AS exists`),
  )
  return rows[0]?.exists ?? false
}

/** Definitive terminal failure only; never retries or provider deferrals. */
export async function markCopyrightEmailRecommendationRunFailed(runId: string): Promise<void> {
  await write(sql`/* markCopyrightEmailRecommendationRunFailed */
    UPDATE copyright_notice_email_intake_recommendation_identities SET failed_at = clock_timestamp()
    WHERE id = ${runId} AND completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL`)
}

/** The input no longer applies (erased receipt or missing source); no result will be written. */
export async function markCopyrightEmailRecommendationRunExpired(runId: string): Promise<void> {
  await write(sql`/* markCopyrightEmailRecommendationRunExpired */
    UPDATE copyright_notice_email_intake_recommendation_identities SET expired_at = clock_timestamp()
    WHERE id = ${runId} AND completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL`)
}
