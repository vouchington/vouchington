import type { TransactionQuery } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'
import { v7 as uuidv7 } from 'uuid'
import { seedUser } from '../run-support.mts'

const BACKGROUND_ROWS = 6000
const REVIEWED_HISTORY_ROWS = 10_000
const CHUNK_SIZE = 1000
export const STAFF_EMAIL_QUEUE_RECEIVED_AT = '2000-01-01T00:00:00.123456Z'
const BACKGROUND_RECEIVED_AT = '2001-01-01T00:00:00.000000Z'

export async function seedCopyrightStaffEmailQueue(
  transaction: TransactionQuery,
  eligibleCount: number,
) {
  const foregroundIds = Array.from({ length: eligibleCount * 2 }, () => uuidv7()).toSorted()
  const eligibleIds = foregroundIds.filter((_, index) => index % 2 === 0)
  const backgroundIds = Array.from({ length: BACKGROUND_ROWS }, () => uuidv7()).toSorted()
  const historyIds = Array.from({ length: REVIEWED_HISTORY_ROWS }, () => uuidv7())
  const queueIds = [...foregroundIds, ...backgroundIds]
  const ids = [...queueIds, ...historyIds]
  const replyId = eligibleIds[1]!
  const reviewedIds = [...historyIds]
  const erasedIds = []
  const withoutPointerIds = []
  for (const [index, id] of queueIds.entries()) {
    if (index < foregroundIds.length && index % 2 === 0) continue
    const group = Math.floor(index / 2) % 3
    if (group === 0) reviewedIds.push(id)
    if (group === 1) erasedIds.push(id)
    if (group === 2) withoutPointerIds.push(id)
  }

  const mediaTypeId = await upsertMediaTypes('message/rfc822', { query: transaction })

  // Seed the read-only corpus in batches without intake ingestion or delivery side effects.
  for (let start = 0; start < ids.length; start += CHUNK_SIZE) {
    const batch = ids.slice(start, start + CHUNK_SIZE)
    await transaction(
      `/* seedCopyrightStaffEmailQueueStorage */
      INSERT INTO copyright_notice_storage_objects (storage_key)
      SELECT 'explain-staff-email-queue/' || id FROM unnest($1::uuid[]) AS fixture(id)`,
      [batch],
    )
    await transaction(
      `/* seedCopyrightStaffEmailQueueIntakes */
      INSERT INTO copyright_notice_email_intakes
        (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256, raw_storage_key_sha256, raw_media_type_id,
         raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict, virus_verdict)
      SELECT fixture.id, object.storage_key,
        CASE WHEN fixture.id = ANY($2::uuid[]) THEN $3::timestamptz
          WHEN fixture.id = ANY($5::uuid[]) THEN '1999-01-01T00:00:00Z'::timestamptz
          ELSE $6::timestamptz END,
        object.id, sha256(uuid_send(fixture.id)), sha256(convert_to(object.storage_key, 'UTF8')),
        $4::bigint, 1, 'pass', 'pass', 'pass', 'pass', 'pass'
      FROM unnest($1::uuid[]) AS fixture(id)
      JOIN copyright_notice_storage_objects object ON object.storage_key = 'explain-staff-email-queue/' || fixture.id`,
      [
        batch,
        foregroundIds,
        STAFF_EMAIL_QUEUE_RECEIVED_AT,
        mediaTypeId,
        historyIds,
        BACKGROUND_RECEIVED_AT,
      ],
    )
  }
  await transaction(
    `/* seedCopyrightStaffEmailQueueReviewedReceipts */
    UPDATE copyright_notice_email_intakes
    SET review_decision = 'rejected', reviewed_at = CURRENT_TIMESTAMP, reviewed_by_id = $1::uuid,
      review_rationale_ciphertext = 'explain-fixture'
    WHERE id = ANY($2::uuid[])`,
    [seedUser.id, reviewedIds],
  )
  await transaction(
    `/* seedCopyrightStaffEmailQueueErasedReceipts */
    UPDATE copyright_notice_email_intakes SET erased_at = CURRENT_TIMESTAMP
    WHERE id = ANY($1::uuid[])`,
    [erasedIds],
  )
  // Retention first clears the evidence pointer; test that guard independently of erased_at.
  await transaction(
    `/* permitCopyrightStaffEmailQueuePointerErasure */
    SELECT set_config('app.copyright_retention_erasure', 'on', true)`,
  )
  await transaction(
    `/* seedCopyrightStaffEmailQueueClearedPointers */
    UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL WHERE id = ANY($1::uuid[])`,
    [withoutPointerIds],
  )
  await transaction(
    `/* seedCopyrightStaffEmailQueueReply */
    UPDATE copyright_notice_email_intakes SET
      parse_status = 'succeeded', parsed_at = CURRENT_TIMESTAMP,
      sender_email_ciphertext = 'seed', subject_ciphertext = 'seed', body_ciphertext = 'seed',
      reply_references_ciphertext = 'seed', attachments = '[]'::jsonb
    WHERE id = $1::uuid`,
    [replyId],
  )

  return {
    eligibleIds,
    replyId,
    intakeIds: ids,
  }
}
