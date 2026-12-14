import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  eraseCopyrightEmailIntakeEvidence,
  markUnlinkedCopyrightEmailIntakeErased,
} from '../services/copyright-notices/operational-retention-email-intake-page.mts'

const DAY_MS = 24 * 60 * 60 * 1_000

export async function readCopyrightEmailReceiptErasedAt(intakeId: string): Promise<Date | null> {
  const { rows } = await read<{ erased_at: Date | null }>(sql`
    /* readCopyrightEmailReceiptErasedAt */
    SELECT erased_at FROM copyright_notice_email_intakes WHERE id = ${intakeId}`)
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
}> {
  const { rows } = await read<{
    intake_exists: boolean
    receipt_exists: boolean
    has_raw_object: boolean
    parse_count: number
    attachment_count: number
    delivery_body: string | null
  }>(sql`/* readCopyrightIntakeRetentionState */
    SELECT EXISTS (SELECT 1 FROM copyright_notice_email_intakes WHERE id = ${intakeId}) AS intake_exists,
      EXISTS (SELECT 1 FROM copyright_notice_email_intakes WHERE id = ${intakeId}) AS receipt_exists,
      EXISTS (SELECT 1 FROM copyright_notice_email_intakes
        WHERE id = ${intakeId} AND raw_storage_object_id IS NOT NULL) AS has_raw_object,
      (SELECT (parse_status IS NOT NULL)::integer FROM copyright_notice_email_intakes
        WHERE id = ${intakeId}) AS parse_count,
      (SELECT COALESCE(jsonb_array_length(attachments), 0) FROM copyright_notice_email_intakes
        WHERE id = ${intakeId}) AS attachment_count,
      (SELECT body_ciphertext FROM copyright_notice_delivery_work_items
        WHERE copyright_notice_email_intake_id = ${intakeId}
        ORDER BY id DESC LIMIT 1) AS delivery_body`)
  const row = rows[0]!
  return {
    intakeExists: row.intake_exists,
    receiptExists: row.receipt_exists,
    hasRawObject: row.has_raw_object,
    parseCount: row.parse_count,
    attachmentCount: row.attachment_count,
    deliveryBody: row.delivery_body,
  }
}

/** Commit the receipt erasure tick through the production unlinked-intake retention page. */
export async function commitCopyrightEmailReceiptErasureMarker(intakeId: string): Promise<void> {
  if ((await readCopyrightEmailReceiptErasedAt(intakeId)) !== null) return
  await using transaction = await beginTransaction()
  const erased = await markUnlinkedCopyrightEmailIntakeErased(
    transaction,
    intakeId,
    new Date(Date.now() + 365 * DAY_MS),
  )
  if (!erased) throw new Error('Expected the owned copyright email intake to be erasable')
  await transaction.commit()
}

export async function eraseCopyrightEmailIntakeThroughRetention(intakeId: string): Promise<void> {
  await commitCopyrightEmailReceiptErasureMarker(intakeId)
  await eraseCopyrightEmailIntakeEvidence(intakeId, 20)
}
