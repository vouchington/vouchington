import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { deleteCopyrightEmailRecommendationPage } from '@services/copyright-notices/operational-retention-email-intake-operations'
import { DEFAULT_DATA_RETENTION_CONFIG } from '@services/data-retention/config'
import { postSeedTimestampMs, seedUuid, seedUuidAtTimestamp } from '../seed-data/common.mts'

export const recommendationRelation = 'copyright_notice_email_intake_recommendation_identities'
export const reviewRelation = 'copyright_notice_email_intake_reviews'
export const recommendationPageSize = DEFAULT_DATA_RETENTION_CONFIG.batch_size
export const recommendationRetentionSetting = 'app.copyright_operational_retention'
export const enableRecommendationRetention = `/* enableUnlinkedRecommendationFixtureRetention */ SET LOCAL ${recommendationRetentionSetting} = 'on'`

const anchor = new Date(postSeedTimestampMs(0))
const priorMonth = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - 1, 1)
export const targetReceipt = seedUuidAtTimestamp(priorMonth, 1_370_000)
export const crossMonthReceipt = seedUuidAtTimestamp(priorMonth, 1_370_001)
const otherReceipts = Array.from({ length: 200 }, (_, index) =>
  seedUuidAtTimestamp(anchor.getTime(), 1_371_000 + index),
)
const receiptIds = [targetReceipt, crossMonthReceipt, ...otherReceipts]
export const targetRecommendations = Array.from(
  { length: recommendationPageSize + 3 },
  (_, index) => seedUuidAtTimestamp(anchor.getTime(), 1_381_000 + index),
)
// A later review keeps its exact ciphertext while disposable payloads from both months drain.
export const crossMonthRecommendations = [
  seedUuidAtTimestamp(priorMonth, 1_380_000),
  seedUuidAtTimestamp(priorMonth, 1_380_001),
  seedUuidAtTimestamp(anchor.getTime(), 1_380_002),
]
const recommendationCountPerOtherReceipt = 10
export const unrelatedRecommendations = Array.from(
  { length: otherReceipts.length * recommendationCountPerOtherReceipt },
  (_, index) => seedUuidAtTimestamp(anchor.getTime(), 1_390_000 + index),
)
export const targetReview = seedUuidAtTimestamp(anchor.getTime(), 1_400_000)
export const crossMonthReview = seedUuidAtTimestamp(anchor.getTime(), 1_400_001)
const reviewIds = [
  targetReview,
  crossMonthReview,
  ...otherReceipts.map((_, index) => seedUuidAtTimestamp(anchor.getTime(), 1_401_000 + index)),
]
const reviewedRecommendations = [
  targetRecommendations[0]!,
  crossMonthRecommendations[0]!,
  ...otherReceipts.map((_, index) =>
    index % 2 === 0 ? unrelatedRecommendations[index * recommendationCountPerOtherReceipt]! : null,
  ),
]
const recommendationIds = [
  ...targetRecommendations,
  ...crossMonthRecommendations,
  ...unrelatedRecommendations,
]
const recommendationOwners = [
  ...targetRecommendations.map(() => targetReceipt),
  ...crossMonthRecommendations.map(() => crossMonthReceipt),
  ...otherReceipts.flatMap(id => Array<string>(recommendationCountPerOtherReceipt).fill(id)),
]

/** The immutable review and its receipt remain reusable in the disposable harness. */
export async function seedCopyrightUnlinkedRecommendations(query: TransactionQuery): Promise<void> {
  await query(
    `/* seedCopyrightUnlinkedRecommendationStorage */
     INSERT INTO copyright_notice_storage_objects (id, storage_key)
     SELECT id, 'explain-unlinked-recommendation-' || id
     FROM unnest($1::uuid[]) AS input(id) ON CONFLICT (id) DO NOTHING`,
    [receiptIds],
  )
  await query(
    `/* seedCopyrightUnlinkedRecommendationIntakes */
     INSERT INTO copyright_notice_email_intakes
       (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256, raw_storage_key_sha256, raw_media_type_id,
        raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict, virus_verdict)
     SELECT id, 'explain-unlinked-recommendation-' || id, uuid_extract_timestamp(id), id,
       sha256(uuid_send(id)), sha256(convert_to('explain-unlinked-recommendation-' || id, 'UTF8')),
       (SELECT id FROM media_types ORDER BY id LIMIT 1),
       1, 'pass', 'pass', 'pass', 'pass', 'pass'
     FROM unnest($1::uuid[]) AS input(id) ON CONFLICT (id) DO NOTHING`,
    [receiptIds],
  )
  await query(
    `/* seedCopyrightUnlinkedRecommendations */
     INSERT INTO ${recommendationRelation}
       (id, copyright_notice_email_intake_id, input_sha256, prompt_version, model,
        structured_output_ciphertext, completed_at, is_retained_for_review)
     SELECT id, owner_id, sha256(uuid_send(id)), 'explain-v1', 'explain-model', 'synthetic-ciphertext',
       CURRENT_TIMESTAMP, COALESCE(id = ANY($3::uuid[]), false)
     FROM unnest($1::uuid[], $2::uuid[]) AS input(id, owner_id)
     ON CONFLICT (copyright_notice_email_intake_id, id) DO NOTHING`,
    [recommendationIds, recommendationOwners, reviewedRecommendations],
  )
  await query(
    `/* seedCopyrightUnlinkedRecommendationReviews */
     INSERT INTO ${reviewRelation}
       (id, copyright_notice_email_intake_id, copyright_notice_email_intake_recommendation_id,
        reviewed_at, reviewed_by_id, decision, rationale_ciphertext)
     SELECT id, owner_id, recommendation_id, uuid_extract_timestamp(id), $4,
       'rejected', 'synthetic-ciphertext'
     FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS input(id, owner_id, recommendation_id)
     WHERE NOT EXISTS (SELECT 1 FROM ${reviewRelation} review
       WHERE review.copyright_notice_email_intake_id = input.owner_id AND review.id = input.id)`,
    [reviewIds, receiptIds, reviewedRecommendations, seedUuid(0, '01')],
  )
  await query(
    `/* seedCopyrightUnlinkedRecommendationReviewOwner */
     UPDATE copyright_notice_email_intakes
     SET review_decision = 'rejected', reviewed_at = uuid_extract_timestamp(input.review_id),
       reviewed_by_id = $3, review_rationale_ciphertext = 'synthetic-ciphertext'
     FROM unnest($1::uuid[], $2::uuid[]) AS input(receipt_id, review_id)
     WHERE id = input.receipt_id AND review_decision IS NULL`,
    [[targetReceipt, crossMonthReceipt], [targetReview, crossMonthReview], seedUuid(0, '01')],
  )
}

export async function checkCrossMonthHistory(query: TransactionQuery): Promise<void> {
  assert.equal(await deleteCopyrightEmailRecommendationPage(query, crossMonthReceipt, 1), 1)
  const { rows: continuation } = await query<{ id: string }>(
    `/* checkCopyrightUnlinkedCrossMonthContinuation */
     SELECT id FROM ${recommendationRelation}
     WHERE copyright_notice_email_intake_id = $1 AND structured_output_ciphertext IS NOT NULL
       AND NOT is_retained_for_review ORDER BY id`,
    [crossMonthReceipt],
  )
  assert.deepEqual(
    continuation.map(row => row.id),
    crossMonthRecommendations.slice(2),
  )
  assert.equal(await deleteCopyrightEmailRecommendationPage(query, crossMonthReceipt, 1), 1)
  assert.equal(await deleteCopyrightEmailRecommendationPage(query, crossMonthReceipt, 1), 0)
  const { rows } = await query<{ reviewed_id: string; ciphertext: string }>(
    `/* checkCopyrightUnlinkedCrossMonthSurvivor */
     SELECT id AS reviewed_id,
       structured_output_ciphertext AS ciphertext
     FROM ${recommendationRelation} WHERE copyright_notice_email_intake_id = $1 AND is_retained_for_review`,
    [crossMonthReceipt],
  )
  assert.deepEqual(rows, [
    { reviewed_id: crossMonthRecommendations[0], ciphertext: 'synthetic-ciphertext' },
  ])
}
