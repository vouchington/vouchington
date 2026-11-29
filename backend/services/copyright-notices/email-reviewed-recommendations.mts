import type { TransactionQuery } from '@data-stores/psql/types'
import { COPYRIGHT_EMAIL_RECOMMENDATION_UNAVAILABLE } from '@modules/on-error/error-codes'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'

function assertRecommendationAvailable(value: unknown): asserts value {
  if (!value)
    throw createHttpError(422, 'Email recommendation output is unavailable for review', {
      code: COPYRIGHT_EMAIL_RECOMMENDATION_UNAVAILABLE,
    })
}

export function assertEmailReviewSource<T>(
  source: T | null | undefined,
  recommendationId: string | null,
  notFoundMessage = 'Copyright email intake not found',
): asserts source is T {
  if (recommendationId !== null) assertRecommendationAvailable(source)
  assert(source, 404, notFoundMessage)
}

/** A replay may verify the retained identity after its operational output has expired. */
export async function assertRecommendationScope(
  transaction: TransactionQuery,
  intakeId: string,
  recommendationId: string | null,
): Promise<void> {
  if (recommendationId === null) return
  const { rows } = await transaction(sql`/* checkReviewedCopyrightEmailRecommendationScope */
    SELECT id FROM copyright_notice_email_intake_recommendation_identities
    WHERE id = ${recommendationId} AND copyright_notice_email_intake_receipt_id = ${intakeId}`)
  assertRecommendationAvailable(rows[0])
}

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
  assertRecommendationAvailable(rowCount === 1)
}
