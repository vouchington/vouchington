import type { TransactionQuery } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'

/** Saves the exact ciphertext as part of the transaction recording the first legal decision. */
export async function retainReviewedCopyrightEmailRecommendation(
  transaction: TransactionQuery,
  intakeId: string,
  recommendationId: string | null,
): Promise<void> {
  if (recommendationId === null) return
  const { rowCount } = await transaction(sql`/* retainReviewedCopyrightEmailRecommendation */
    WITH selected AS (
      SELECT COALESCE(
        (SELECT recommendation.structured_output_ciphertext
          FROM copyright_notice_email_intake_recommendations recommendation
          WHERE recommendation.id = ${recommendationId}
            AND recommendation.copyright_notice_email_intake_id = intake.id),
        CASE WHEN intake.current_recommendation_identity_id = ${recommendationId}
          THEN intake.current_recommendation_output_ciphertext END
      ) AS ciphertext
      FROM copyright_notice_email_intakes intake
      JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
      WHERE intake.id = ${intakeId}
        AND intake.raw_storage_object_id IS NOT NULL AND receipt.erased_at IS NULL
    )
    INSERT INTO copyright_notice_email_reviewed_recommendations (
      copyright_notice_email_intake_receipt_id,
      copyright_notice_email_intake_recommendation_id,
      structured_output_ciphertext
    )
    SELECT ${intakeId}, ${recommendationId}, ciphertext FROM selected WHERE ciphertext IS NOT NULL`)
  assert(rowCount === 1, 422, 'Email recommendation output is unavailable for review')
}
