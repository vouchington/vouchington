import { randomBytes } from 'node:crypto'
import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { deleteChildPage } from '../services/copyright-notices/operational-retention-email-intake-operations.mts'
import {
  type CopyrightReceiptReviewFixture,
  seedBeforeCopyrightReceiptErasure,
} from './copyright-receipt-review-retirement.mts'

export async function readCurrentCopyrightEmailRecommendation(intakeId: string): Promise<{
  recommendation_id: string
  structured_output_ciphertext: string
} | null> {
  const { rows } = await read<{
    recommendation_id: string
    structured_output_ciphertext: string
  }>(sql`/* readCurrentCopyrightEmailRecommendation */
    SELECT current_recommendation_identity_id AS recommendation_id,
      current_recommendation_output_ciphertext AS structured_output_ciphertext
    FROM copyright_notice_email_intakes
    WHERE id = ${intakeId} AND current_recommendation_identity_id IS NOT NULL
      AND current_recommendation_output_ciphertext IS NOT NULL`)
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
    SELECT copyright_notice_email_intake_recommendation_id AS recommendation_id,
      structured_output_ciphertext
    FROM copyright_notice_email_reviewed_recommendations
    WHERE copyright_notice_email_intake_receipt_id = ${intakeId}`)
  return rows[0] ?? null
}

/** Creates the retained recommendation while the receipt still owns a live source. */
export async function seedReviewedCopyrightEmailRecommendation(
  receipt: CopyrightReceiptReviewFixture,
) {
  await seedBeforeCopyrightReceiptErasure(receipt, transaction =>
    transaction(sql`/* seedReviewedCopyrightEmailRecommendation */
    WITH identity AS (
      INSERT INTO copyright_notice_email_intake_recommendation_identities (
        copyright_notice_email_intake_receipt_id, input_sha256, prompt_version
      ) VALUES (${receipt.id}, ${randomBytes(32)}, 'retention-test-v1') RETURNING id
    )
    INSERT INTO copyright_notice_email_reviewed_recommendations (
      copyright_notice_email_intake_receipt_id, copyright_notice_email_intake_recommendation_id,
      structured_output_ciphertext
    )
    SELECT ${receipt.id}, id, 'v1:advisory' FROM identity`),
  )
}

/** Attempts to write disposable output using only the recommendation's retained identity. */
export async function reinsertCopyrightEmailRecommendationForTest(
  intakeId: string,
  recommendationId: string,
): Promise<void> {
  await write(sql`/* reinsertCopyrightEmailRecommendationForTest */
    INSERT INTO copyright_notice_email_intake_recommendations (
      id, copyright_notice_email_intake_id, input_sha256, prompt_version, model,
      structured_output_ciphertext
    )
    SELECT id, copyright_notice_email_intake_receipt_id, input_sha256, prompt_version, 'test-model',
      'v1:advisory'
    FROM copyright_notice_email_intake_recommendation_identities
    WHERE id = ${recommendationId} AND copyright_notice_email_intake_receipt_id = ${intakeId}`)
}

/** Exercise one actual bounded recommendation page without a scheduled sweep's SSI contention. */
export async function deleteCopyrightRecommendationPageForTest(
  intakeId: string,
  limit: number,
): Promise<number> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* enableCopyrightRecommendationPageForTest */
    SELECT set_config('app.copyright_operational_retention', 'on', true)`)
  const deleted = await deleteChildPage(
    transaction,
    intakeId,
    limit,
    'copyright_notice_email_intake_recommendations',
  )
  await transaction.commit()
  return deleted
}
