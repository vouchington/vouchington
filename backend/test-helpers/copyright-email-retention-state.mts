import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { randomUUID } from 'node:crypto'
import {
  createCopyrightEmailIntake,
  type CopyrightEmailIntake,
} from '../services/copyright-notices/email-intakes.mts'
import { PASSING_COPYRIGHT_EMAIL_SES_VERDICTS } from './services/copyright-notices/email-ses-verdicts.mts'
import { eraseIntakePage } from '../services/copyright-notices/operational-retention-email-intake-page.mts'

const DAY_MS = 24 * 60 * 60 * 1_000

export async function readCopyrightEmailReceiptErasedAt(intakeId: string): Promise<Date | null> {
  const { rows } = await read<{ erased_at: Date | null }>(sql`
    /* readCopyrightEmailReceiptErasedAt */
    SELECT erased_at FROM copyright_notice_email_intake_receipts WHERE id = ${intakeId}`)
  if (!rows[0]) throw new Error('Owned copyright email receipt was not found')
  return rows[0].erased_at
}

export async function readCopyrightIntakeRetentionState(intakeId: string): Promise<{
  intakeExists: boolean
  receiptExists: boolean
  hasRawObject: boolean
  parseCount: number
  attachmentCount: number
  deliveryBody: string | null
  ancestorCount: number
}> {
  const { rows } = await read<{
    intake_exists: boolean
    receipt_exists: boolean
    has_raw_object: boolean
    parse_count: number
    attachment_count: number
    delivery_body: string | null
    ancestor_count: number
  }>(sql`/* readCopyrightIntakeRetentionState */
    SELECT EXISTS (SELECT 1 FROM copyright_notice_email_intakes WHERE id = ${intakeId}) AS intake_exists,
      EXISTS (SELECT 1 FROM copyright_notice_email_intake_receipts WHERE id = ${intakeId}) AS receipt_exists,
      EXISTS (SELECT 1 FROM copyright_notice_email_intakes
        WHERE id = ${intakeId} AND raw_storage_object_id IS NOT NULL) AS has_raw_object,
      (SELECT COUNT(*)::integer FROM copyright_notice_email_intake_parses
        WHERE copyright_notice_email_intake_id = ${intakeId}) AS parse_count,
      (SELECT COUNT(*)::integer FROM copyright_notice_email_intake_attachments
        WHERE copyright_notice_email_intake_id = ${intakeId}) AS attachment_count,
      (SELECT body_ciphertext FROM copyright_notice_delivery_work_items
        WHERE copyright_notice_email_intake_receipt_id = ${intakeId}
        ORDER BY id DESC LIMIT 1) AS delivery_body,
      (SELECT COUNT(*)::integer FROM copyright_notice_email_message_ancestors
        WHERE reply_message_intake_receipt_id = ${intakeId}
          OR ancestor_message_intake_receipt_id = ${intakeId}) AS ancestor_count`)
  const row = rows[0]!
  return {
    intakeExists: row.intake_exists,
    receiptExists: row.receipt_exists,
    hasRawObject: row.has_raw_object,
    parseCount: row.parse_count,
    attachmentCount: row.attachment_count,
    deliveryBody: row.delivery_body,
    ancestorCount: row.ancestor_count,
  }
}

/** Commit the receipt erasure tick through the production unlinked-intake retention page. */
export async function commitCopyrightEmailReceiptErasureMarker(intakeId: string): Promise<void> {
  if ((await readCopyrightEmailReceiptErasedAt(intakeId)) !== null) return
  await using transaction = await beginTransaction()
  // The first page for an unerased receipt only commits the replay fence; later pages own storage.
  const page = await eraseIntakePage(transaction, intakeId, new Date(Date.now() + 365 * DAY_MS), 1)
  if (!page.erased) throw new Error('Expected the owned copyright email receipt to be erasable')
  await transaction.commit()
}

/** Run the production unlinked-intake erasure pages until the live intake row is deleted. */
export async function eraseCopyrightEmailIntakeThroughRetention(intakeId: string): Promise<void> {
  const cutoff = new Date(Date.now() + 365 * DAY_MS)
  for (let tick = 0; tick < 30; tick += 1) {
    await using transaction = await beginTransaction()
    const page = await eraseIntakePage(transaction, intakeId, cutoff, 20)
    if (page.failure)
      throw new Error(`Copyright email intake ${intakeId} erasure page failed`, {
        cause: page.failure,
      })
    await transaction.commit()
    if (page.complete) return
  }
  throw new Error(`Copyright email intake ${intakeId} was not erased in 30 pages`)
}

/** A distinct SES receipt proposing to own the same stored evidence object. */
export function admitCopyrightIntakeSharingEvidence(
  source: CopyrightEmailIntake,
  preserveRawEvidence?: () => Promise<string>,
) {
  return createCopyrightEmailIntake({
    sesMessageId: `shared-evidence-${randomUUID()}`,
    receivedAt: source.received_at,
    rawStorageKey: source.raw_storage_key,
    rawSha256: source.raw_sha256,
    rawMimeType: source.raw_mime_type,
    rawByteSize: source.raw_byte_size,
    sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    preserveRawEvidence,
  })
}
