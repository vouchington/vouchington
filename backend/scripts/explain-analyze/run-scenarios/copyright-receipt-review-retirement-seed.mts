import assert from 'node:assert/strict'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'
import sql from 'sql-template-strings'
import { seedUser } from '../run-support.mts'
import { timeSeed } from '../seed-diagnostics.mts'
import type { Candidate } from './copyright-receipt-review-retirement-fixture.mts'

const intakeRelation = 'copyright_notice_email_intakes'
const batchSize = 2_000

/** Use the same pointer transition as production before testing review retirement. */
export async function seedReviews(
  candidates: readonly Candidate[],
  recentIds: readonly string[],
): Promise<number> {
  const mediaTypeId = await upsertMediaTypes('message/rfc822')
  assert(mediaTypeId)
  const recentReviewedAt = new Date()
  recentReviewedAt.setUTCFullYear(recentReviewedAt.getUTCFullYear() - 1)
  const ids = [...candidates.map(candidate => candidate.id), ...recentIds]
  const reviewedAts = [
    ...candidates.map(candidate => candidate.reviewedAt),
    ...recentIds.map(() => recentReviewedAt),
  ]
  let inserted = 0
  for (let start = 0; start < ids.length; start += batchSize) {
    const end = start + batchSize
    inserted += await seedReviewBatch(
      ids.slice(start, end),
      reviewedAts.slice(start, end),
      mediaTypeId,
    )
  }
  return inserted
}

async function seedReviewBatch(ids: string[], reviewedAts: Date[], mediaTypeId: string) {
  return timeSeed('seedReviews', [intakeRelation], async () => {
    await using transaction = await beginTransaction()
    await transaction(sql`/* seedCopyrightReceiptReviewStorage */
      INSERT INTO copyright_notice_storage_objects (id, storage_key)
      SELECT id, 'explain-retirement-' || id::text FROM unnest(${ids}::uuid[]) fixture(id)`)
    await transaction(sql`/* enableCopyrightReceiptReviewSeedErasure */
      SET LOCAL app.copyright_retention_erasure = 'on'`)
    const { rowCount } = await transaction(sql`/* seedCopyrightReceiptReviewCapacity */
      INSERT INTO copyright_notice_email_intakes (
        id, amazon_ses_message_id, raw_sha256, raw_storage_key_sha256, raw_storage_object_id,
        raw_byte_size, received_at, raw_media_type_id, spf_verdict, dkim_verdict, dmarc_verdict,
        spam_verdict, virus_verdict, erased_at, review_decision, reviewed_at, reviewed_by_id,
        review_rationale_ciphertext
      )
      SELECT id, 'explain-retirement-' || id::text, sha256(id::text::bytea),
        sha256(id::text::bytea), id, 12, reviewed_at, ${mediaTypeId},
        'pass', 'pass', 'pass', 'pass', 'pass', reviewed_at, 'rejected',
        reviewed_at, ${seedUser.id}, 'v1:fixture'
      FROM unnest(${ids}::uuid[], ${reviewedAts}::timestamptz[]) fixture(id, reviewed_at)
      ORDER BY hashtext(id::text)`)
    await clearFixtureEvidence(transaction, ids)
    await transaction.commit()
    return rowCount ?? 0
  })
}

async function clearFixtureEvidence(transaction: TransactionQuery, ids: string[]): Promise<void> {
  await transaction(sql`/* enableCopyrightReceiptReviewSeedErasure */
      SET LOCAL app.copyright_retention_erasure = 'on'`)
  await transaction(sql`/* unlinkCopyrightReceiptReviewSeedStorage */
      UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL
      WHERE id = ANY(${ids}::uuid[])`)
  await transaction(sql`/* removeCopyrightReceiptReviewSeedStorage */
      DELETE FROM copyright_notice_storage_objects WHERE id = ANY(${ids}::uuid[])`)
}
