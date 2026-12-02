import type { QueryExecutor, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { deleteCopyrightEvidenceObjectVersionPage } from './evidence-object-version-page.mts'

/** A child page is capped independently; an incomplete intake stays at the cursor until the next page. */
export async function deleteChildPage(
  transaction: QueryExecutor,
  intakeId: string,
  remaining: number,
  table: string,
  column = 'copyright_notice_email_intake_id',
  orderBy = 'id',
): Promise<number> {
  if (table === 'copyright_notice_email_intake_recommendations') {
    // Every payload has a receipt-owned identity. Retained identities may widen the
    // partition bounds after payload deletion, but cannot exclude any live payload.
    const { rowCount } = await transaction(sql`/* deleteUnlinkedCopyrightEmailRecommendations */
      WITH owner AS MATERIALIZED (SELECT ${intakeId}::uuid AS intake_id), deletable AS MATERIALIZED (
        SELECT id FROM copyright_notice_email_intake_recommendations
        WHERE copyright_notice_email_intake_id = (SELECT intake_id FROM owner)
          AND id >= (SELECT id FROM copyright_notice_email_intake_recommendation_identities
            WHERE copyright_notice_email_intake_receipt_id = (SELECT intake_id FROM owner)
            ORDER BY id LIMIT 1)
          AND id <= (SELECT id FROM copyright_notice_email_intake_recommendation_identities
            WHERE copyright_notice_email_intake_receipt_id = (SELECT intake_id FROM owner)
            ORDER BY id DESC LIMIT 1)
        ORDER BY id LIMIT ${remaining}
      ), bounds AS MATERIALIZED (
        SELECT min(id::text)::uuid AS min_id, max(id::text)::uuid AS max_id FROM deletable
      )
      DELETE FROM copyright_notice_email_intake_recommendations recommendation
      USING deletable
      WHERE recommendation.copyright_notice_email_intake_id = (SELECT intake_id FROM owner)
        AND recommendation.id >= (SELECT min_id FROM bounds)
        AND recommendation.id <= (SELECT max_id FROM bounds)
        AND recommendation.id = deletable.id`)
    return rowCount ?? 0
  }
  const { rowCount } = await transaction(
    sql`/* deleteUnlinkedCopyrightEmailIntakeChildPage */
      WITH owner AS MATERIALIZED (SELECT ${intakeId}::uuid AS intake_id)
      DELETE FROM `
      .append(table)
      .append(sql` WHERE ctid IN (
        SELECT ctid FROM `)
      .append(table)
      .append(sql` WHERE `)
      .append(column)
      .append(sql` = (SELECT intake_id FROM owner)`)
      .append(sql` ORDER BY `)
      .append(orderBy)
      .append(sql` LIMIT ${remaining})`),
  )
  return rowCount ?? 0
}

/** The marker evaluates eligibility in the same snapshot as the receipt write. */
export function copyrightEmailIntakeErasureEligibilitySql(intakeId: string, cutoff: Date) {
  return sql`SELECT intake.id
    FROM copyright_notice_email_intakes intake
    JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
    WHERE intake.id = ${intakeId} AND receipt.erased_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_email_intake_notice_links link
        WHERE link.copyright_notice_email_intake_id = intake.id)
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_correspondence_messages correspondence
        WHERE correspondence.copyright_notice_email_intake_id = intake.id)
      AND NOT EXISTS (SELECT 1 FROM copyright_email_receipt_preservation_holds hold
        WHERE hold.copyright_notice_email_intake_receipt_id = intake.id AND hold.released_at IS NULL)
      AND (intake.raw_storage_object_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM copyright_notice_delivery_work_items delivery
        WHERE delivery.copyright_notice_email_intake_receipt_id = intake.id
          AND delivery.state IN ('pending', 'claimed')
      ))
      AND GREATEST(
      intake.created_at, intake.received_at,
      (SELECT parse.created_at FROM copyright_notice_email_intake_parses parse
       WHERE parse.copyright_notice_email_intake_id = intake.id ORDER BY parse.id DESC LIMIT 1),
      (SELECT attachment.created_at FROM copyright_notice_email_intake_attachments attachment
       WHERE attachment.copyright_notice_email_intake_id = intake.id ORDER BY attachment.id DESC LIMIT 1),
      intake.recommendation_completed_at,
      receipt.reviewed_at,
      (SELECT max(hold.released_at) FROM copyright_email_receipt_preservation_holds hold
       WHERE hold.copyright_notice_email_intake_receipt_id = receipt.id),
      (SELECT reference.created_at FROM copyright_notice_email_thread_references reference
       WHERE reference.copyright_notice_email_intake_id = intake.id ORDER BY reference.id DESC LIMIT 1),
      (SELECT max(delivery.updated_at) FROM copyright_notice_delivery_work_items delivery
       WHERE delivery.copyright_notice_email_intake_receipt_id = intake.id),
      (SELECT rationale.created_at FROM copyright_decision_rationales rationale
       WHERE rationale.copyright_notice_email_intake_receipt_id = intake.id
       ORDER BY rationale.id DESC LIMIT 1)
    ) <= ${cutoff}`
}

export async function eraseStorage(
  transaction: TransactionQuery,
  intakeId: string,
  storageObjectId: string | null,
  workLimit: number,
): Promise<{ complete: boolean; scanned: number }> {
  if (!storageObjectId) return { complete: true, scanned: 0 }
  const { rows } = await transaction<{ storage_key: string; is_deletion_claimed: boolean }>(
    sql`/* readUnlinkedCopyrightEmailStorageObject */
      SELECT storage_key, is_deletion_claimed FROM copyright_notice_storage_objects
      WHERE id = ${storageObjectId}`,
  )
  const object = rows[0]
  if (!object) throw new Error('Copyright email evidence object is missing')
  if (!object.is_deletion_claimed) {
    // This existing registry lock is scoped to the object this transaction will change:
    // claim it, or unlink our shared pointer (which advances its reference generation).
    const { rowCount } = await transaction(sql`/* lockUnlinkedCopyrightEmailStorageObject */
      SELECT id FROM copyright_notice_storage_objects
      WHERE id = ${storageObjectId} AND NOT is_deletion_claimed FOR UPDATE`)
    if (!rowCount) return { complete: false, scanned: 0 }
    const { rows: ownership } = await transaction<{ is_exclusive: boolean }>(sql`
      /* checkUnlinkedCopyrightEmailStorageOwnership */
      SELECT NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intakes other
        WHERE other.raw_storage_object_id = ${storageObjectId} AND other.id <> ${intakeId}
      ) AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_evidence_artifacts artifact
        WHERE artifact.storage_object_id = ${storageObjectId}
      ) AS is_exclusive`)
    if (ownership[0]!.is_exclusive) {
      // Reuse the evidence registry's one-way deletion claim. Commit it before touching S3.
      await transaction(sql`/* claimUnlinkedCopyrightEmailStorageDeletion */
        UPDATE copyright_notice_storage_objects SET is_deletion_claimed = true
        WHERE id = ${storageObjectId}`)
      return { complete: false, scanned: 0 }
    }
    await clearStoragePointer(transaction, intakeId, storageObjectId)
    return { complete: true, scanned: 0 }
  }

  const versionPage = await deleteCopyrightEvidenceObjectVersionPage(object.storage_key, workLimit)
  if (versionPage.hasMore) return { complete: false, scanned: versionPage.scanned }
  await clearStoragePointer(transaction, intakeId, storageObjectId)
  await transaction(sql`/* deleteUnlinkedCopyrightEmailStorageObject */
    DELETE FROM copyright_notice_storage_objects WHERE id = ${storageObjectId}`)
  return { complete: true, scanned: versionPage.scanned }
}

async function clearStoragePointer(
  transaction: TransactionQuery,
  intakeId: string,
  storageObjectId: string,
): Promise<void> {
  await transaction(sql`/* clearUnlinkedCopyrightEmailStorageObject */
    UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL
    WHERE id = ${intakeId} AND raw_storage_object_id = ${storageObjectId}`)
}
