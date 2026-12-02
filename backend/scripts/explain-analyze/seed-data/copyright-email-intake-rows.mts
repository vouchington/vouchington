import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'

export async function seedCopyrightEmailIntakeRows(
  query: TransactionQuery,
  ids: string[],
  received: Date,
  keyPrefix: string,
): Promise<void> {
  const mediaTypeId = await upsertMediaTypes('message/rfc822', { query })
  const storage = await query(
    `/* seedCopyrightEmailIntakeRows:storage */
     INSERT INTO copyright_notice_storage_objects (id, storage_key)
     SELECT id, $2::text || id FROM unnest($1::uuid[]) AS item(id)`,
    [ids, keyPrefix],
  )
  assert.equal(storage.rowCount, ids.length)
  const receipts = await query(
    `/* seedCopyrightEmailIntakeRows:receipts */
     INSERT INTO copyright_notice_email_intake_receipts
       (id, amazon_ses_message_id, raw_sha256, raw_storage_key_sha256, raw_byte_size)
     SELECT id, $2::text || id, sha256(uuid_send(id)),
       sha256(convert_to($2::text || id, 'UTF8')), 32
     FROM unnest($1::uuid[]) AS item(id)`,
    [ids, keyPrefix],
  )
  assert.equal(receipts.rowCount, ids.length)
  const intakes = await query(
    `/* seedCopyrightEmailIntakeRows:intakes */
     INSERT INTO copyright_notice_email_intakes
       (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256,
        raw_media_type_id, raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict,
        spam_verdict, virus_verdict)
     SELECT id, $4::text || id, $2::timestamptz, id,
       sha256(uuid_send(id)), $3::bigint,
       32, 'pass', 'pass', 'pass', 'pass', 'pass'
     FROM unnest($1::uuid[]) AS item(id)`,
    [ids, received, mediaTypeId, keyPrefix],
  )
  assert.equal(intakes.rowCount, ids.length)
}

/** Remove the fixture's live rows after its children drain, leaving the replay receipts. */
export async function deleteSeededCopyrightEmailIntakeRows(query: TransactionQuery, ids: string[]) {
  await query(
    `/* deleteSeededCopyrightEmailIntakes */
     DELETE FROM copyright_notice_email_intakes WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  await query(
    `/* deleteSeededCopyrightEmailStorage */
     DELETE FROM copyright_notice_storage_objects WHERE id = ANY($1::uuid[])`,
    [ids],
  )
}
