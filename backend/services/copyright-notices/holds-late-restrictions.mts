import { insertCopyrightActionIntents } from './action-intent-insertion.mts'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import {
  getImagePlacementsForCopyright,
  withholdImagePlacementsForCopyright,
  type CopyrightImagePlacement,
} from '@services/images/placements'
import {
  lockImageDeliveryMutation,
  prepublishImagePlacementDenialBatch,
} from '@services/media-delivery-safety'
import { assertMediaDeliveryLegalEnforcementEnabled } from '@modules/aws'
import { getCopyrightSweepLimits } from './work-limits.mts'

/** A qualifying hold is governed by receipt time. Its later review cannot leave an already
 * restored tuple available: each target is fenced, denied, and given durable hold provenance. */
export async function activateLateCopyrightLegalHoldRestrictions(
  assessmentId: string,
  targetIds: string[],
  receivedAt: Date,
  transaction: TransactionQuery,
): Promise<string[]> {
  const { batchSize } = getCopyrightSweepLimits()
  const sortedTargetIds = targetIds.toSorted()
  type Restriction = { id: string; placement_id: string; upload: boolean }
  const rows: Restriction[] = []
  for (let offset = 0; offset < sortedTargetIds.length; offset += batchSize) {
    const chunk = sortedTargetIds.slice(offset, offset + batchSize)
    // oxlint-disable no-await-in-loop -- chunked late-hold activation runs sequentially within this transaction
    // no-mistakes-disable-next-line query-reached-per-item: chunked by DynamicConfig batch_size (hard max 100) over targetIds
    const { rows: chunkRows } = await transaction<Restriction>(sql`
      /* activateLateCopyrightLegalHoldRestrictions */
      WITH prior AS (
        SELECT DISTINCT ON (r.copyright_notice_target_id)
          r.copyright_notice_target_id, r.authorizing_assessment_id,
          r.copyright_notice_submission_id, r.is_authorizing_assessment_automated
        FROM copyright_restrictions r
        WHERE r.copyright_notice_target_id = ANY(${chunk}::uuid[])
          AND r.lifted_at IS NOT NULL
          AND r.lifted_at >= ${receivedAt}
        ORDER BY r.copyright_notice_target_id, r.imposed_at DESC, r.id DESC
        LIMIT ${batchSize}
      ), inserted AS (
        INSERT INTO copyright_restrictions (
          copyright_notice_target_id, authorizing_assessment_id, copyright_notice_submission_id,
          is_authorizing_assessment_automated, imposed_at, imposed_by_id,
          human_reviewed_at, human_review_action, human_reviewed_by_id
        ) SELECT prior.copyright_notice_target_id, prior.authorizing_assessment_id,
            CASE WHEN prior.authorizing_assessment_id IS NULL THEN
              (SELECT copyright_notice_submission_id FROM copyright_notice_legal_hold_assessments WHERE id = ${assessmentId})
              ELSE NULL END,
            prior.is_authorizing_assessment_automated, CURRENT_TIMESTAMP, NULL, NULL, NULL, NULL
        FROM prior
        ORDER BY prior.copyright_notice_target_id ASC NULLS LAST
        LIMIT ${batchSize}
        ON CONFLICT (copyright_notice_target_id) WHERE lifted_at IS NULL DO NOTHING
        RETURNING id, copyright_notice_target_id
      ), active_restrictions AS (
        -- The second arm reads the pre-statement snapshot. inserted returns only new rows.
        SELECT inserted.id, inserted.copyright_notice_target_id
        FROM inserted
        UNION ALL
        (
          SELECT r.id, r.copyright_notice_target_id
          FROM copyright_restrictions r
          WHERE r.copyright_notice_target_id = ANY(${chunk}::uuid[])
            AND r.lifted_at IS NULL
            AND (
              r.copyright_notice_submission_id IS NOT NULL
              OR EXISTS (
                SELECT 1 FROM copyright_legal_hold_restrictions hold_binding
                WHERE hold_binding.copyright_restriction_id = r.id
              )
            )
          LIMIT ${batchSize}
        )
      ), bound AS (
        INSERT INTO copyright_legal_hold_restrictions (
          copyright_restriction_id, copyright_notice_legal_hold_assessment_id
        ) SELECT active.id, ${assessmentId} FROM active_restrictions active
        ORDER BY active.id ASC NULLS LAST
        ON CONFLICT ON CONSTRAINT copyright_legal_hold_restrictions_pkey DO NOTHING
      ) SELECT inserted.id, target.placement_id, binding.media_upload_id IS NOT NULL AS upload
        FROM inserted JOIN copyright_notice_targets target ON target.id = inserted.copyright_notice_target_id
        LEFT JOIN copyright_notice_target_images binding ON binding.copyright_notice_target_id = target.id
        LIMIT ${batchSize}
    `)
    // oxlint-enable no-await-in-loop
    rows.push(...chunkRows)
  }
  if (rows.length === 0) return []
  const images = rows.filter(row => !row.upload)
  const uploads = rows.filter(row => row.upload)
  const revisions = new Map<string, number>()
  if (uploads.length) {
    // lock-reason: prevents: overlapping late holds locking the same uploads in opposite orders; writer: activateLateCopyrightLegalHoldRestrictions.
    const locked = await transaction<{ id: string; revision: number; withheld: boolean }>(sql`
      /* lockLateHoldUploads */
      SELECT id, revision, copyright_withheld_at IS NOT NULL AS withheld
      FROM media_placements
      WHERE id = ANY(${uploads.map(row => row.placement_id)}::uuid[]) AND retired_at IS NULL
      ORDER BY id FOR NO KEY UPDATE`)
    for (const placement of locked.rows) revisions.set(placement.id, placement.revision)
    const available = locked.rows.filter(row => !row.withheld)
    if (available.length)
      await transaction(sql`/* withholdLateHoldUploads */
        UPDATE media_placements SET copyright_withheld_at = CURRENT_TIMESTAMP, revision = revision + 1
        WHERE id = ANY(${available.map(row => row.id)}::uuid[])`)
  }
  const uploadIntents = uploads.flatMap(row => {
    const revision = revisions.get(row.placement_id)
    return revision === undefined
      ? []
      : [{ restrictionId: row.id, placementRevision: revision, action: 'withhold' as const }]
  })
  if (!images.length)
    return (await insertCopyrightActionIntents(transaction, uploadIntents)).map(intent => intent.id)
  assertMediaDeliveryLegalEnforcementEnabled()
  // Acquire all placement locks before reading revisions. Each denial uses one of those same
  // placement IDs and runs in the same transaction, which has already marked delivery authority started.
  await lockImageDeliveryMutation(transaction, {
    placementIds: images.map(restriction => restriction.placement_id),
  })
  const placements = await getImagePlacementsForCopyright(
    images.map(restriction => restriction.placement_id),
    { query: transaction },
  )
  const live = images
    .flatMap(restriction => {
      const placement = placements.get(restriction.placement_id)
      return placement && !placement.deleted ? [{ restriction, placement }] : []
    })
    .toSorted((a, b) => a.placement.placementId.localeCompare(b.placement.placementId))
  // Targets of one notice can share a placement at different revisions; fence each placement once.
  const toWithhold = [
    ...new Map(
      live.flatMap(({ placement }) =>
        placement.withheld ? [] : [[placement.placementId, placement] as const],
      ),
    ).values(),
  ]
  await publishAndApplyLateHoldDenials(toWithhold, transaction)
  const intents = await insertCopyrightActionIntents(transaction, [
    ...uploadIntents,
    ...live.map(({ restriction, placement }) => ({
      restrictionId: restriction.id,
      placementRevision: placement.revision,
      action: 'withhold' as const,
    })),
  ])
  return intents.map(intent => intent.id)
}

async function publishAndApplyLateHoldDenials(
  placements: readonly CopyrightImagePlacement[],
  transaction: TransactionQuery,
): Promise<void> {
  await prepublishImagePlacementDenialBatch(
    placements.map(placement => ({
      placementId: placement.placementId,
      revision: placement.revision,
      imageId: placement.imageId,
    })),
    { query: transaction, placementLocked: true },
  )
  await withholdImagePlacementsForCopyright(
    placements.map(placement => ({
      placementId: placement.placementId,
      expectedRevision: placement.revision,
    })),
    { query: transaction },
  )
}
