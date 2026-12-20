import type { QueryExecutor, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { deleteCopyrightEvidenceObjectVersionPage } from './evidence-object-version-page.mts'

/** Delete one bounded page of private recommendations after intake erasure commits. */
export async function deleteCopyrightEmailRecommendationPage(
  transaction: QueryExecutor,
  intakeId: string,
  remaining: number,
): Promise<number> {
  // Materialize the receipt ID so custom plans keep the intake-scoped index instead of walking __unreviewed.
  const { rowCount } = await transaction(sql`/* deleteUnlinkedCopyrightEmailRecommendations */
    WITH receipt AS MATERIALIZED (SELECT ${intakeId}::uuid AS id),
    page AS MATERIALIZED (
      SELECT candidate.id FROM receipt
      CROSS JOIN LATERAL (
        SELECT id FROM copyright_notice_email_intake_recommendation_identities
        WHERE copyright_notice_email_intake_id = receipt.id
          AND structured_output_ciphertext IS NOT NULL AND NOT is_retained_for_review
        ORDER BY id LIMIT (SELECT ${remaining}::int)
      ) candidate
    )
    UPDATE copyright_notice_email_intake_recommendation_identities recommendation
    SET structured_output_ciphertext = NULL
    WHERE recommendation.id = ANY(ARRAY(SELECT id FROM page))
      AND NOT recommendation.is_retained_for_review
      AND recommendation.structured_output_ciphertext IS NOT NULL`)
  return rowCount ?? 0
}

export function copyrightUnlinkedEmailErasureEligibility(cutoff: Date) {
  return sql`intake.copyright_notice_id IS NULL
    AND intake.review_decision IS DISTINCT FROM 'approved'
    AND (intake.raw_storage_object_id IS NOT NULL OR (intake.erased_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_recommendation_identities recommendation
      WHERE recommendation.copyright_notice_email_intake_id = intake.id
        AND recommendation.structured_output_ciphertext IS NOT NULL AND NOT recommendation.is_retained_for_review
    )))
    AND NOT EXISTS (
      SELECT 1 FROM copyright_email_receipt_preservation_holds hold
      WHERE hold.copyright_notice_email_intake_id = intake.id AND hold.released_at IS NULL
    )
    AND (intake.erased_at IS NOT NULL OR (
      GREATEST(intake.created_at, intake.received_at, intake.parsed_at,
        intake.recommendation_completed_at, intake.reviewed_at,
        (SELECT max(hold.released_at) FROM copyright_email_receipt_preservation_holds hold
         WHERE hold.copyright_notice_email_intake_id = intake.id),
        (SELECT max(delivery.updated_at) FROM copyright_notice_delivery_work_items delivery
         WHERE delivery.copyright_notice_email_intake_id = intake.id),
        (SELECT rationale.created_at FROM copyright_decision_rationales rationale
         WHERE rationale.copyright_notice_email_intake_id = intake.id ORDER BY rationale.id DESC LIMIT 1)
      ) <= ${cutoff} AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_delivery_work_items delivery
        WHERE delivery.copyright_notice_email_intake_id = intake.id
          AND delivery.state IN ('pending', 'claimed')
      )
    ))`
}

export async function eraseStorage(
  transaction: TransactionQuery,
  intakeId: string,
  storageObjectId: string | null,
  workLimit: number,
): Promise<{ complete: boolean; scanned: number }> {
  if (!storageObjectId) return { complete: true, scanned: 0 }
  // lock-reason: prevents: deleting evidence versions while another intake attaches the object; writer: createCopyrightEmailIntake.
  const { rows } = await transaction<{
    storage_key: string
  }>(sql`/* lockUnlinkedCopyrightEmailStorageObject */
    SELECT storage_key FROM copyright_notice_storage_objects
    WHERE id = ${storageObjectId} FOR UPDATE`)
  if (rows.length === 0) throw new Error('Copyright email evidence object is missing')
  const { rows: ownership } = await transaction<{
    is_exclusive: boolean
  }>(sql`/* checkUnlinkedCopyrightEmailStorageOwnership */
    SELECT NOT EXISTS (
      SELECT 1 FROM copyright_notice_email_intakes other
      WHERE other.raw_storage_object_id = ${storageObjectId} AND other.id <> ${intakeId}
    ) AND NOT EXISTS (
      SELECT 1 FROM copyright_notice_evidence_artifacts artifact
      WHERE artifact.storage_object_id = ${storageObjectId}
    ) AS is_exclusive`)
  const versionPage = ownership[0]?.is_exclusive
    ? await deleteCopyrightEvidenceObjectVersionPage(rows[0]!.storage_key, workLimit)
    : { hasMore: false, scanned: 0 }
  if (versionPage.hasMore) return { complete: false, scanned: versionPage.scanned }
  await transaction(sql`/* clearUnlinkedCopyrightEmailStorageObject */
    UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL WHERE id = ${intakeId}`)
  if (ownership[0]?.is_exclusive) {
    await transaction(sql`/* deleteUnlinkedCopyrightEmailStorageObject */
      DELETE FROM copyright_notice_storage_objects WHERE id = ${storageObjectId}`)
  }
  return { complete: true, scanned: versionPage.scanned }
}
