import { lockCopyrightPlacementTransitions } from './action-delivery-placement-locking.mts'
import { createCopyrightRestrictionDecisionNoticesInTransaction } from './restriction-outcome-notices.mts'
import { runSequentially } from '@modules/utils/run-sequentially'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { insertCopyrightActionIntents } from './action-intent-insertion.mts'
import { collectKeysetPages } from './bounded-reads.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

/** Retain the filing itself as the real ground, without claiming it has been assessed. */
export async function imposeCopyrightCourtFilingRestrictions(
  noticeId: string,
  submissionId: string,
  now: Date,
  query: TransactionQuery,
): Promise<string[]> {
  const pageSize = getCopyrightSweepLimits().batchSize
  // no-mistakes-disable-next-line query-reached-per-item: each capped page resumes after the last distinct placement ID so the full filing scope can be locked in placement order.
  const placements = await collectKeysetPages<{ id: string }>(pageSize, async (after, limit) => {
    const afterId = after?.id ?? null
    const { rows } = await query<{ id: string }>(sql`
      /* imposeCopyrightCourtFilingRestrictions:placements */
      SELECT DISTINCT placement.id FROM media_placements placement
      JOIN copyright_notice_targets target ON target.placement_id = placement.id
      WHERE target.copyright_notice_id = ${noticeId}
        AND (${afterId}::uuid IS NULL OR placement.id > ${afterId}::uuid)
      ORDER BY placement.id ASC
      LIMIT ${limit}
    `)
    return rows
  })
  await lockCopyrightPlacementTransitions(
    placements.map(placement => placement.id),
    query,
  )
  const { rows: created } = await query<{
    id: string
    copyright_notice_target_id: string
  }>(sql`/* imposeCopyrightCourtFilingRestrictions */
    INSERT INTO copyright_restrictions (
      copyright_notice_target_id, copyright_notice_submission_id, imposed_at
    ) SELECT target.id, ${submissionId}, ${now}
    FROM copyright_notice_targets target WHERE target.copyright_notice_id = ${noticeId}
    ORDER BY target.id
    ON CONFLICT (copyright_notice_target_id) WHERE lifted_at IS NULL DO NOTHING
    RETURNING id, copyright_notice_target_id
  `)
  await runSequentially(
    created.map(
      restriction => () =>
        createCopyrightRestrictionDecisionNoticesInTransaction(
          {
            noticeId,
            targetId: restriction.copyright_notice_target_id,
            restrictionId: restriction.id,
            event: 'restricted',
          },
          query,
        ),
    ),
  )
  const previousRevision = new Map<string, number>()
  // Sorted actual writes share the other mutation writers' order, including retired bindings.
  await runSequentially(
    placements.map(placement => async () => {
      const { rows: withheld } = await query<{ prior_revision: number }>(sql`
      /* imposeCopyrightCourtFilingRestrictions:withhold */
      UPDATE media_placements placement
      SET copyright_withheld_at = ${now}, revision = placement.revision + 1
      WHERE placement.id = ${placement.id} AND placement.copyright_withheld_at IS NULL
      RETURNING WITH (OLD AS prior) prior.revision AS prior_revision
    `)
      if (withheld[0]) previousRevision.set(placement.id, withheld[0].prior_revision)
    }),
  )
  const rows = await readActiveFilingRestrictions(noticeId, 'withhold', pageSize, query)
  const intents = await insertCopyrightActionIntents(
    query,
    rows.map(row => ({
      restrictionId: row.id,
      placementRevision: previousRevision.get(row.placement_id) ?? row.revision,
      action: 'withhold' as const,
    })),
  )
  return intents.map(intent => intent.id)
}

/** Any assessment can release the shared filing ground once every current blocker clears. */
export async function insertCopyrightCourtFilingRestoreIntents(
  noticeId: string,
  query: TransactionQuery,
): Promise<string[]> {
  const rows = await readActiveFilingRestrictions(
    noticeId,
    'restore',
    getCopyrightSweepLimits().batchSize,
    query,
  )
  const intents = await insertCopyrightActionIntents(
    query,
    rows.map(row => ({
      restrictionId: row.id,
      placementRevision: row.revision,
      action: 'restore' as const,
    })),
  )
  return intents.map(intent => intent.id)
}

type FilingRestriction = { id: string; placement_id: string; revision: number }

// Withhold every active ground, but only restore restrictions originating from a filing.
function readActiveFilingRestrictions(
  noticeId: string,
  action: 'withhold' | 'restore',
  pageSize: number,
  query: TransactionQuery,
) {
  // no-mistakes-disable-next-line query-reached-per-item: each capped page resumes after the last restriction ID so action intents cover every eligible target on the notice.
  return collectKeysetPages<FilingRestriction>(pageSize, async (after, limit) => {
    const afterId = after?.id ?? null
    const { rows: page } = await query<FilingRestriction>(sql`
        /* readActiveFilingRestrictions */
        SELECT restriction.id, placement.id AS placement_id, placement.revision
        FROM copyright_restrictions restriction
        JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
        JOIN media_placements placement ON placement.id = target.placement_id
        WHERE target.copyright_notice_id = ${noticeId}
          AND (${action === 'withhold'}::boolean OR restriction.copyright_notice_submission_id IS NOT NULL)
          AND restriction.lifted_at IS NULL
          AND (${afterId}::uuid IS NULL OR restriction.id > ${afterId}::uuid)
        ORDER BY restriction.id ASC
        LIMIT ${limit}
      `)
    return page
  })
}
