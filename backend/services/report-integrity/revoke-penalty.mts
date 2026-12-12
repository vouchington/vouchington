import { recordModeratorAction } from '@services/moderator-actions'
import {
  registerPostCommitAction,
  runWithTransaction,
  write,
  type TransactionQuery,
} from '@data-stores/psql'
import { markJwtStale } from '@services/jwt-session/invalidation'
import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import type { ReportAbusePenalty } from './get-penalties.mts'
import {
  attachReportIntegrityPenaltyLabels,
  type IntegrityPenaltyLabels,
} from './penalty-labels.mts'

export type RevokeReportAbusePenaltyResult = {
  penalty: ReportAbusePenalty & IntegrityPenaltyLabels
  // Swift requires both top-level IDs to decode ReportIntegrityPenaltyRevokeResponse.
  penaltyId: string
  userId: string
}

export async function revokeReportAbusePenalty(
  currentUserId: string,
  penaltyId: string,
): Promise<RevokeReportAbusePenaltyResult> {
  // Two revocations can each see the other's penalty as active. SERIALIZABLE
  // rolls one back so they cannot both commit without clearing the stamp.
  const revoked = await conflictOnSerializationFailure(
    () => runWithTransaction(undefined, revokePenaltyInTransaction, { serializable: true }),
    'Report abuse penalties changed concurrently',
  )
  const [labelledPenalty] = await attachReportIntegrityPenaltyLabels([revoked], write)
  return { penalty: labelledPenalty!, penaltyId: revoked.id, userId: revoked.user_id }

  async function revokePenaltyInTransaction(query: TransactionQuery) {
    const { rows } = await query(sql`/* revokeReportAbusePenalty */
      UPDATE report_abuse_penalties
      SET
        revoked_at    = NOW(),
        revoked_by_id = ${currentUserId}
      WHERE id = ${penaltyId}
        AND revoked_at IS NULL
      RETURNING
        id,
        user_id,
        reason,
        source_flag_id,
        created_by_id,
        revoked_at,
        revoked_by_id,
        reviewed_at,
        reviewed_by_id,
        review_due_at,
        created_at,
        updated_at
    `)

    const penalty = rows[0] as ReportAbusePenalty | undefined
    if (!penalty) throw createHttpError(404, 'Report abuse penalty not found or already revoked')

    const cleared = await query(sql`/* revokeReportAbusePenalty_clearStamp */
      UPDATE users
      SET bad_faith_reporter_at = NULL
      WHERE id = ${penalty.user_id}
        AND bad_faith_reporter_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM report_abuse_penalties
          WHERE user_id = ${penalty.user_id}
            AND revoked_at IS NULL
        )
      RETURNING id
    `)

    const clearedUserId = (cleared.rows[0] as { id: string } | undefined)?.id
    await recordModeratorAction(
      currentUserId,
      {
        actionType: 'report_integrity_penalty_revoke',
        reportAbusePenaltyId: penaltyId,
        targetUserId: penalty.user_id,
        metadata: { before: { revoked_at: null }, after: { revoked_at: penalty.revoked_at } },
      },
      { query },
    )
    // Invalidate the JWT so the trust-tier penalty is lifted on next refresh.
    if (clearedUserId) {
      registerPostCommitAction(query, async () => {
        await markJwtStale(clearedUserId)
      })
    }

    return penalty
  }
}
