import { beginTransaction } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { completeCopyrightEmailRecommendationRun } from './email-recommendation-runs.mts'
import { copyrightEmailIntakePurpose } from './email-intakes.mts'

type CopyrightEmailRecommendationInput = {
  intakeId: string
  /** Completes this admitted run in the same transaction as the result. */
  runId?: string
  inputSha256: Buffer
  promptVersion: string
  model: string
  structuredOutput: Record<string, unknown>
}

/** Cross-workspace persistence boundary used by the copyright email agent. */
export async function appendCopyrightEmailIntakeRecommendation(
  input: CopyrightEmailRecommendationInput,
): Promise<boolean> {
  assert(input.inputSha256.length === 32, 422, 'Recommendation input SHA-256 must be 32 bytes')
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{
    amazon_ses_message_id: string
    has_live_source: boolean
  }>(sql`/* appendCopyrightEmailIntakeRecommendation:source */
    SELECT intake.amazon_ses_message_id,
      (intake.raw_storage_object_id IS NOT NULL AND receipt.erased_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intake_notice_links link
        JOIN copyright_notices notice ON notice.id = link.copyright_notice_id
        WHERE link.live_intake_id = intake.id AND notice.evidence_erased_at IS NOT NULL
      )) AS has_live_source
    FROM copyright_notice_email_intakes intake
    JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
    WHERE intake.id = ${input.intakeId}`)
  const intake = rows[0]
  assert(intake, 404, 'Copyright email intake not found')
  if (!intake.has_live_source) return false
  const recommendationId = uuidv7()
  const outputCiphertext = encryptSecret(
    JSON.stringify(input.structuredOutput),
    copyrightEmailIntakePurpose(intake.amazon_ses_message_id),
  )
  const { rows: insertedIdentity } = await transaction<{ id: string }>(sql`
    /* appendCopyrightEmailIntakeRecommendation:identity */
    INSERT INTO copyright_notice_email_intake_recommendation_identities
      (id, copyright_notice_email_intake_receipt_id, input_sha256, prompt_version)
    VALUES (${recommendationId}, ${input.intakeId}, ${input.inputSha256}, ${input.promptVersion})
    ON CONFLICT (copyright_notice_email_intake_receipt_id, input_sha256, prompt_version)
    DO NOTHING RETURNING id`)
  if (insertedIdentity.length === 0) {
    if (input.runId) {
      const { rows: existing } = await transaction<{ id: string }>(sql`
        /* appendCopyrightEmailIntakeRecommendation:existing */
        SELECT id FROM copyright_notice_email_intake_recommendation_identities
        WHERE copyright_notice_email_intake_receipt_id = ${input.intakeId}
          AND input_sha256 = ${input.inputSha256} AND prompt_version = ${input.promptVersion}`)
      const existingId = existing[0]?.id
      if (
        existingId &&
        (await completeCopyrightEmailRecommendationRun(
          transaction,
          input.runId,
          input.intakeId,
          existingId,
        ))
      )
        await transaction.commit()
    }
    return false
  }
  await transaction(sql`/* appendCopyrightEmailIntakeRecommendation */
    INSERT INTO copyright_notice_email_intake_recommendations (
      id, copyright_notice_email_intake_id, input_sha256, prompt_version, model,
      structured_output_ciphertext
    ) VALUES (${recommendationId}, ${input.intakeId}, ${input.inputSha256}, ${input.promptVersion},
      ${input.model}, ${outputCiphertext})
  `)
  const { rowCount: updated } =
    await transaction(sql`/* appendCopyrightEmailIntakeRecommendation:current */
    UPDATE copyright_notice_email_intakes SET
      recommendation_completed_at = clock_timestamp(),
      current_recommendation_identity_id = ${recommendationId},
      current_recommendation_output_ciphertext = ${outputCiphertext}
    WHERE id = ${input.intakeId} AND fn_copyright_email_has_live_source(id)
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intake_notice_links link
        JOIN copyright_notices notice ON notice.id = link.copyright_notice_id
        WHERE link.live_intake_id = ${input.intakeId} AND notice.evidence_erased_at IS NOT NULL
      )`)
  if (!updated) return false
  if (
    input.runId &&
    !(await completeCopyrightEmailRecommendationRun(
      transaction,
      input.runId,
      input.intakeId,
      recommendationId,
    ))
  )
    return false
  await transaction.commit()
  return true
}
