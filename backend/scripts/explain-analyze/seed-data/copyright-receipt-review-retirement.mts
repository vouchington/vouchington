import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'
import sql from 'sql-template-strings'
import { seedUser } from '../run-support.mts'
import { deleteSeededCopyrightEmailIntakeRows } from './copyright-email-intake-rows.mts'

const sourceBatchSize = 1_000
const storagePrefix = 'explain-retirement/'

/** Create reviewed history while its source is live, then erase the fixture's private intakes. */
export async function seedReceiptReviewRetirementRows(
  candidates: readonly { id: string; reviewedAt: Date }[],
  recentIds: string[],
) {
  const oldIds = candidates.map(candidate => candidate.id)
  const oldReviewedAts = candidates.map(candidate => candidate.reviewedAt)
  const receiptIds = [...oldIds, ...recentIds]

  await using query = await beginTransaction()
  const mediaTypeId = await upsertMediaTypes('message/rfc822', { query })
  assert.ok(mediaTypeId)
  const receipts = await query(sql`/* seedCopyrightReceiptReviewCapacity */
    INSERT INTO copyright_notice_email_intake_receipts
      (id, amazon_ses_message_id, raw_sha256, raw_storage_key_sha256, raw_byte_size,
       review_decision, reviewed_at, reviewed_by_id, review_rationale_ciphertext)
    SELECT id, 'explain-retirement-' || id::text, sha256('fixture MIME'::bytea),
      sha256(convert_to(${storagePrefix} || id::text, 'UTF8')), 12,
      'rejected', reviewed_at, ${seedUser.id}::uuid, 'v1:fixture'
    FROM (
      SELECT id, reviewed_at
      FROM unnest(${oldIds}::uuid[], ${oldReviewedAts}::timestamptz[]) AS old(id, reviewed_at)
      UNION ALL
      SELECT id, CURRENT_TIMESTAMP - interval '1 year' FROM unnest(${recentIds}::uuid[]) AS recent(id)
    ) AS fixture
    ORDER BY hashtext(id::text)`)
  assert.equal(receipts.rowCount, receiptIds.length)

  // Give each intake its own registry row to distribute reference-generation writes.
  for (let offset = 0; offset < receiptIds.length; offset += sourceBatchSize) {
    const page = receiptIds.slice(offset, offset + sourceBatchSize)
    const storage = await query(sql`/* seedCopyrightReceiptReviewStorage */
      INSERT INTO copyright_notice_storage_objects (id, storage_key)
      SELECT id, ${storagePrefix} || id::text FROM unnest(${page}::uuid[]) AS fixture(id)`)
    assert.equal(storage.rowCount, page.length)
    const intakes: { rowCount: number | null } =
      await query(sql`/* seedCopyrightReceiptReviewIntakes */
      INSERT INTO copyright_notice_email_intakes
        (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256,
         raw_media_type_id, raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict, virus_verdict)
      SELECT id, amazon_ses_message_id, uuid_extract_timestamp(id), id, raw_sha256,
        ${mediaTypeId}, raw_byte_size, 'pass', 'pass', 'pass', 'pass', 'pass'
      FROM copyright_notice_email_intake_receipts WHERE id = ANY(${page}::uuid[])`)
    assert.equal(intakes.rowCount, page.length)
  }

  const recommendations = await query(sql`/* seedCopyrightReceiptReviewedRecommendationCapacity */
    WITH identities AS (
      INSERT INTO copyright_notice_email_intake_recommendation_identities
        (id, copyright_notice_email_intake_receipt_id, input_sha256, prompt_version)
      SELECT id, id, sha256(uuid_send(id)), 'explain-reviewed-v1'
      FROM unnest(${receiptIds}::uuid[]) AS fixture(id)
      RETURNING id
    )
    INSERT INTO copyright_notice_email_reviewed_recommendations (
      copyright_notice_email_intake_receipt_id, copyright_notice_email_intake_recommendation_id,
      structured_output_ciphertext
    )
    SELECT id, id, 'v1:fixture' FROM identities`)
  assert.equal(recommendations.rowCount, receiptIds.length)

  await query(sql`/* permitCopyrightReceiptReviewFixtureErasure */
    SELECT set_config('app.copyright_retention_erasure', 'on', true),
      set_config('app.copyright_operational_retention', 'on', true)`)
  const marked = await query(sql`/* markCopyrightReceiptReviewFixturesErased */
    UPDATE copyright_notice_email_intake_receipts SET erased_at = reviewed_at
    WHERE id = ANY(${receiptIds}::uuid[])`)
  assert.equal(marked.rowCount, receiptIds.length)
  // The storage-reference protection trigger runs once per deleted intake.
  for (let offset = 0; offset < receiptIds.length; offset += sourceBatchSize) {
    const page = receiptIds.slice(offset, offset + sourceBatchSize)
    await deleteSeededCopyrightEmailIntakeRows(query, page)
  }
  await query.commit()
}
