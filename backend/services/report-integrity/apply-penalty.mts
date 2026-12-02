import { recordModeratorAction } from '@services/moderator-actions'
import {
  registerPostCommitAction,
  runWithTransaction,
  write,
  type TransactionQuery,
} from '@data-stores/psql'
import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { markJwtStaleBatch } from '@services/jwt-session/invalidation'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import { FLAG_COLUMNS_WITH_HOSTNAME } from './flag-columns.mts'
import type { ReportIntegrityFlag } from './create-flag.mts'
import { attachReportFlagEntityLabels } from './flag-entity-labels.mts'

export type AppliedReportAbusePenalty = {
  id: string
  user_id: string
}

export type ApplyReportAbusePenaltyResult = {
  flag: ReportIntegrityFlag & {
    hostname: string | null
    entity_label: string
    reported_username: string | null
    resolver_username: string | null
    resolver_display_name: string | null
  }
  penalized_user_count: number
  /** Created penalty rows, so callers can surface revocable penalty IDs. */
  penalties: AppliedReportAbusePenalty[]
}

/**
 * Resolve a flag as `penalized` and penalize exactly the reporters captured at
 * detection time (the `report_integrity_flag_reporters` rows). Resolution and penalty
 * insertion happen in a single transaction guarded by `resolved_at IS NULL`, so a
 * concurrently dismissed/resolved flag never gets penalties applied, and the penalty
 * set never includes later/unrelated reporters.
 */
export async function applyReportAbusePenalty(
  currentUserId: string,
  flagId: string,
): Promise<ApplyReportAbusePenaltyResult> {
  // Revocation reads the active set before clearing the stamp. Both writers must
  // use SERIALIZABLE so a concurrent insert cannot leave an active penalty unstamped.
  const result = await conflictOnSerializationFailure(
    () =>
      runWithTransaction(undefined, query => applyAndRecordPenalty(currentUserId, flagId, query), {
        serializable: true,
      }),
    'Report abuse penalties changed concurrently',
  )
  // Presentation reads do not participate in deciding the effective penalty set.
  const [flag] = await attachReportFlagEntityLabels([result.flag], write)
  return { flag: flag!, penalized_user_count: result.penalties.length, penalties: result.penalties }
}

async function applyAndRecordPenalty(
  currentUserId: string,
  flagId: string,
  query: TransactionQuery,
) {
  const result = await applyPenaltyInTransaction()
  await recordModeratorAction(
    currentUserId,
    {
      actionType: 'report_integrity_penalty_apply',
      reportIntegrityFlagId: flagId,
      metadata: {
        before: { resolution: null },
        after: { resolution: 'penalized', penalized_user_count: result.penalties.length },
      },
    },
    { query },
  )
  // Invalidate the JWT trust-tier claim for each penalized user after commit.
  if (result.penalties.length > 0) {
    registerPostCommitAction(query, async () => {
      await markJwtStaleBatch(result.penalties.map(p => p.user_id))
    })
  }

  return result

  async function applyPenaltyInTransaction(): Promise<{
    flag: ReportIntegrityFlag & { hostname: string | null }
    penalties: AppliedReportAbusePenalty[]
  }> {
    // Atomically claim the flag as penalized. If another admin already resolved it
    // (e.g. dismissed), this affects 0 rows and we abort without applying penalties.
    const { rows: resolvedRows } = await query(
      sql`/* applyReportAbusePenalty_resolveFlag */
      UPDATE report_integrity_flags
      SET resolved_at = NOW(), resolved_by_id = ${currentUserId}, resolution = 'penalized'
      WHERE id = ${flagId}
        AND resolved_at IS NULL
      RETURNING`.append(FLAG_COLUMNS_WITH_HOSTNAME),
    )
    const resolvedFlag = resolvedRows[0] as
      | (ReportIntegrityFlag & { hostname: string | null })
      | undefined
    if (!resolvedFlag) {
      const { rows } = await query(sql`/* applyReportAbusePenalty_flagExists */
        SELECT EXISTS(SELECT 1 FROM report_integrity_flags WHERE id = ${flagId}) AS flag_exists
      `)
      throw rows[0]?.flag_exists
        ? createHttpError(409, 'Flag is already resolved')
        : createHttpError(404, 'Report integrity flag not found')
    }

    // Insert penalty records for the detection-time reporter set. A reporter hard-deleted
    // since detection has already left the set (CASCADE), so one deleted account does not
    // fail the whole batch; ON CONFLICT skips users already penalized from this flag.
    const { rows: insertedRows } = await query(sql`/* applyReportAbusePenalty_insertPenalties */
      INSERT INTO report_abuse_penalties (user_id, reason, source_flag_id, created_by_id)
      SELECT reporter.user_id, 'mass_report_campaign', ${flagId}::uuid, ${currentUserId}::uuid
      FROM report_integrity_flag_reporters reporter
      WHERE reporter.flag_id = ${flagId}
      ORDER BY reporter.user_id
      ON CONFLICT (user_id, source_flag_id)
        WHERE source_flag_id IS NOT NULL AND revoked_at IS NULL
      DO NOTHING
      RETURNING id, user_id
    `)

    const inserted = insertedRows as AppliedReportAbusePenalty[]
    if (inserted.length === 0) return { flag: resolvedFlag, penalties: inserted }

    // Stamp bad_faith_reporter_at on users who don't already have one set.
    await query(sql`/* applyReportAbusePenalty_stampUsers */
      UPDATE users
      SET bad_faith_reporter_at = NOW()
      WHERE id = ANY(${inserted.map(p => p.user_id)}::uuid[])
        AND bad_faith_reporter_at IS NULL
    `)

    return { flag: resolvedFlag, penalties: inserted }
  }
}
