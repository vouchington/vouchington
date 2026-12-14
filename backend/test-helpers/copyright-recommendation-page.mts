import { randomBytes } from 'node:crypto'
import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { deleteCopyrightEmailRecommendationPage } from '../services/copyright-notices/operational-retention-email-intake-operations.mts'

export async function readCurrentCopyrightEmailRecommendation(intakeId: string): Promise<{
  recommendation_id: string
  structured_output_ciphertext: string
} | null> {
  const { rows } = await read<{
    recommendation_id: string
    structured_output_ciphertext: string
  }>(sql`/* readCurrentCopyrightEmailRecommendation */
    SELECT recommendation.id AS recommendation_id, recommendation.structured_output_ciphertext
    FROM copyright_notice_email_intakes intake
    JOIN copyright_notice_email_intake_recommendation_identities recommendation
      ON recommendation.id = intake.current_recommendation_identity_id
    WHERE intake.id = ${intakeId} AND recommendation.structured_output_ciphertext IS NOT NULL`)
  return rows[0] ?? null
}

export async function readReviewedCopyrightEmailRecommendation(intakeId: string): Promise<{
  recommendation_id: string
  structured_output_ciphertext: string
} | null> {
  const { rows } = await read<{
    recommendation_id: string
    structured_output_ciphertext: string
  }>(sql`/* readReviewedCopyrightEmailRecommendation */
    SELECT id AS recommendation_id, structured_output_ciphertext
    FROM copyright_notice_email_intake_recommendation_identities
    WHERE copyright_notice_email_intake_id = ${intakeId} AND is_retained_for_review`)
  return rows[0] ?? null
}

/** Seeds the retained evidence after an old receipt's operational source has been erased. */
export async function seedReviewedCopyrightEmailRecommendation(intakeId: string): Promise<void> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedReviewedCopyrightEmailRecommendation */
    INSERT INTO copyright_notice_email_intake_recommendation_identities (
      copyright_notice_email_intake_id, input_sha256, prompt_version, model,
      structured_output_ciphertext, completed_at, is_retained_for_review
    ) VALUES (${intakeId}, ${randomBytes(32)}, 'retention-test-v1', 'test-model',
      'v1:advisory', CURRENT_TIMESTAMP, true)`)
  await transaction.commit()
}

/** Exercise one actual bounded recommendation page without a scheduled sweep's SSI contention. */
export async function deleteCopyrightRecommendationPageForTest(
  intakeId: string,
  limit: number,
): Promise<number> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* enableCopyrightRecommendationPageForTest */
    SELECT set_config('app.copyright_operational_retention', 'on', true)`)
  const deleted = await deleteCopyrightEmailRecommendationPage(transaction, intakeId, limit)
  await transaction.commit()
  return deleted
}

/** Create a completed output at a known age without changing the current recommendation. */
export async function seedTestCopyrightEmailOutput(
  intakeId: string,
  id: string,
  reviewed: boolean,
) {
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedTestCopyrightEmailOutput */
    INSERT INTO copyright_notice_email_intake_recommendation_identities (
      id, copyright_notice_email_intake_id, input_sha256, prompt_version, model,
      structured_output_ciphertext, completed_at, is_retained_for_review
    ) VALUES (${id}, ${intakeId}, ${randomBytes(32)}, 'retention-test-v1', 'test-model',
      'v1:advisory', uuid_extract_timestamp(${id}::uuid), ${reviewed})`)
  await transaction.commit()
}
