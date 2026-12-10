import type { TransactionQuery } from '@data-stores/psql'
import { resolveModerationReport } from '@services/moderation-reports/resolve'
import { createPostRemovedNotification } from '@services/notifications/create-post-removed-notification'
import { isHttpError } from 'http-errors'
import { lockPostForProof } from './proof-access.mts'

/** Settle the unanswered report and notify its author within the post deletion transaction. */
export async function prepareExpiredPostProofRemoval(
  query: TransactionQuery,
  postId: string,
  reportId: string,
  systemUserId: string,
): Promise<boolean> {
  try {
    const post = await lockPostForProof(query, postId)
    if (post.legal_hold) return false
    const { rows } = await query<{ id: string }>(
      `/* expirePostProofRequest */
      SELECT id FROM moderation_reports
      WHERE id = $1 AND post_id = $2
        AND reviewed_at IS NULL AND proof_deadline_at <= clock_timestamp()
        AND proof_received_at IS NULL
    `,
      [reportId, postId],
    )
    if (!rows[0]) return false
    await resolveModerationReport(
      reportId,
      { trainingEvidence: 'staff_or_user', status: 'actioned', resolvedById: systemUserId },
      { query },
    )
    if (post.created_by_id) {
      await createPostRemovedNotification(post.created_by_id, postId, query)
    }
    return true
  } catch (err) {
    if (isHttpError(err) && (err.status === 404 || err.status === 409)) return false
    throw err
  }
}
