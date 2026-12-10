import { randomBytes, randomUUID } from 'node:crypto'
import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { retainReviewedCopyrightEmailRecommendation } from '../services/copyright-notices/email-reviewed-recommendations.mts'
import { v7 as uuidv7 } from 'uuid'
import { createTestUserDirect } from './entities/index.mts'

export async function seedCopyrightIntakeLegalDelivery(intakeId: string): Promise<string> {
  const { rows } = await write<{ id: string }>(sql`/* seedCopyrightIntakeLegalDelivery */
    INSERT INTO copyright_notice_delivery_work_items (
      copyright_notice_email_intake_id, recipient_role, delivery_kind, channel,
      idempotency_key, body_ciphertext, delivery_attempted_at, sent_at
    ) VALUES (
      ${intakeId}, 'correspondent', 'email_intake_received', 'email',
      ${`retention-delivery-${randomUUID()}`}, 'v1:receipt', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    ) RETURNING id`)
  return rows[0]!.id
}

export async function readCopyrightIntakeLegalDelivery(id: string): Promise<{
  id: string
  body_ciphertext: string
  failure_ciphertext: string | null
  state: string
  updated_at: Date
  sent_at: Date
  idempotency_key: string
} | null> {
  const { rows } = await read<{
    id: string
    body_ciphertext: string
    failure_ciphertext: string | null
    state: string
    updated_at: Date
    sent_at: Date
    idempotency_key: string
  }>(sql`/* readCopyrightIntakeLegalDelivery */
    SELECT id, body_ciphertext, failure_ciphertext, state, updated_at, sent_at, idempotency_key
    FROM copyright_notice_delivery_work_items WHERE id = ${id}`)
  return rows[0] ?? null
}

export async function seedCopyrightIntakeAuditReview(
  intakeId: string,
  reviewedAt = new Date(),
): Promise<{
  reviewId: string
  recommendationId: string
}> {
  const reviewer = await createTestUserDirect()
  const recommendationId = uuidv7()
  const inputSha256 = randomBytes(32)
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedCopyrightIntakeAuditRecommendationIdentity */
    INSERT INTO copyright_notice_email_intake_recommendation_identities
      (id, copyright_notice_email_intake_id, input_sha256, prompt_version)
    VALUES (${recommendationId}, ${intakeId}, ${inputSha256}, 'retention-test-v1')`)
  await transaction(sql`
    /* seedCopyrightIntakeAuditRecommendation */
    INSERT INTO copyright_notice_email_intake_recommendations
      (id, copyright_notice_email_intake_id, input_sha256, prompt_version, model,
       structured_output_ciphertext)
    VALUES (${recommendationId}, ${intakeId}, ${inputSha256}, 'retention-test-v1', 'test-model', 'v1:advisory')`)
  await transaction(sql`/* seedCopyrightIntakeAuditRecommendationOwner */
    UPDATE copyright_notice_email_intakes SET
      current_recommendation_identity_id = ${recommendationId},
      current_recommendation_output_ciphertext = 'v1:advisory',
      recommendation_completed_at = ${reviewedAt}
    WHERE id = ${intakeId}`)
  await retainReviewedCopyrightEmailRecommendation(transaction, intakeId, recommendationId)
  const { rows } = await transaction<{ id: string }>(sql`/* seedCopyrightIntakeAuditReview */
    INSERT INTO copyright_notice_email_intake_reviews
      (copyright_notice_email_intake_id, copyright_notice_email_intake_recommendation_id,
       reviewed_by_id, reviewed_at, decision, rationale_ciphertext)
    VALUES (${intakeId}, ${recommendationId}, ${reviewer.id}, ${reviewedAt},
      'rejected', 'v1:test-rationale')
    RETURNING id`)
  await transaction(sql`/* seedCopyrightIntakeAuditReviewOwner */
    UPDATE copyright_notice_email_intakes SET
      review_decision = 'rejected', reviewed_at = ${reviewedAt}, reviewed_by_id = ${reviewer.id},
      review_rationale_ciphertext = 'v1:test-rationale'
    WHERE id = ${intakeId}`)
  await transaction.commit()
  return { reviewId: rows[0]!.id, recommendationId }
}

export async function readCopyrightIntakeAuditRecommendation(id: string): Promise<{
  id: string
  structured_output_ciphertext: string
} | null> {
  const { rows } = await read<{ id: string; structured_output_ciphertext: string }>(sql`
    /* readCopyrightIntakeAuditRecommendation */
    SELECT id, structured_output_ciphertext
    FROM copyright_notice_email_intake_recommendations WHERE id = ${id}`)
  return rows[0] ?? null
}

export async function readCopyrightIntakeRecommendationCount(intakeId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`/* readCopyrightIntakeRecommendationCount */
    SELECT COUNT(*)::integer AS count FROM copyright_notice_email_intake_recommendations
    WHERE copyright_notice_email_intake_id = ${intakeId}`)
  return rows[0]!.count
}

export async function readCopyrightIntakeAuditReview(id: string): Promise<{
  id: string
  reviewed_at: Date
  decision: string
  rationale_ciphertext: string
} | null> {
  const { rows } = await read<{
    id: string
    reviewed_at: Date
    decision: string
    rationale_ciphertext: string
  }>(sql`/* readCopyrightIntakeAuditReview */
    SELECT id, reviewed_at, decision, rationale_ciphertext
    FROM copyright_notice_email_intake_reviews WHERE id = ${id}`)
  return rows[0] ?? null
}

export async function linkTestCopyrightEmailIntake(intakeId: string, noticeId: string) {
  const { rowCount } = await write(sql`/* linkTestCopyrightEmailIntake */
    UPDATE copyright_notice_email_intakes SET copyright_notice_id = ${noticeId},
      link_kind = 'thread', correspondence_action = 'pending'
    WHERE id = ${intakeId} AND erased_at IS NULL AND copyright_notice_id IS NULL
  `)
  if (!rowCount) throw new Error('Test intake could not be linked')
}
