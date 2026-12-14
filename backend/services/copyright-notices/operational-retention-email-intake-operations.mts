import type { QueryExecutor, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { deleteCopyrightEvidenceObjectVersionPage } from './evidence-object-version-page.mts'

/** Delete one bounded page of private recommendations after intake erasure commits. */
export async function deleteCopyrightEmailRecommendationPage(
  transaction: QueryExecutor,
  intakeId: string,
  remaining: number,
): Promise<number> {
  // Every payload has a receipt-owned identity. Retained identities may widen the
  // partition bounds after payload deletion, but cannot exclude any live payload.
  const { rowCount } = await transaction(sql`/* deleteUnlinkedCopyrightEmailRecommendations */
    WITH owner AS MATERIALIZED (SELECT ${intakeId}::uuid AS intake_id), deletable AS MATERIALIZED (
      SELECT id FROM copyright_notice_email_intake_recommendations
      WHERE copyright_notice_email_intake_id = (SELECT intake_id FROM owner)
        AND id >= (SELECT id FROM copyright_notice_email_intake_recommendation_identities
          WHERE copyright_notice_email_intake_id = (SELECT intake_id FROM owner)
          ORDER BY id LIMIT 1)
        AND id <= (SELECT id FROM copyright_notice_email_intake_recommendation_identities
          WHERE copyright_notice_email_intake_id = (SELECT intake_id FROM owner)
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

export function copyrightUnlinkedEmailErasureEligibility(cutoff: Date) {
  return sql`intake.copyright_notice_id IS NULL
    AND intake.review_decision IS DISTINCT FROM 'approved'
    AND (intake.raw_storage_object_id IS NOT NULL OR (intake.erased_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_recommendations recommendation
      WHERE recommendation.copyright_notice_email_intake_id = intake.id
        AND recommendation.id >= (
          SELECT id FROM copyright_notice_email_intake_recommendation_identities
          WHERE copyright_notice_email_intake_id = intake.id ORDER BY id LIMIT 1
        )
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
