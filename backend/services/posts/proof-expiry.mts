import { beginTransaction } from '@data-stores/psql'
import { resolveModerationReport } from '@services/moderation-reports/resolve'
import { createPostRemovedNotification } from '@services/notifications/create-post-removed-notification'
import { setPostClearanceStatus } from '@services/post-clearance/set-status'
import { recordModeratorAction } from '@services/moderator-actions'
import { getModerationSystemUserId } from '@services/users/system-users'
import { isHttpError } from 'http-errors'
import { lockPostForProof } from './proof-access.mts'

/** Resolve the unanswered flag and commit an appealable moderation removal together. */
export async function expirePostProofRequest(postId: string, reportId: string): Promise<boolean> {
  const systemUserId = await getModerationSystemUserId()
  try {
    await using query = await beginTransaction()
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
      {
        trainingEvidence: 'staff_or_user',
        status: post.rejected_at ? 'reviewed' : 'actioned',
        resolvedById: systemUserId,
      },
      { query },
    )
    // Keep an independent earlier decision and its appeal intact.
    if (!post.rejected_at) {
      const change = await setPostClearanceStatus(
        postId,
        'rejected',
        systemUserId,
        { query },
        {},
        {
          reasonCode: 'proof_deadline_expired',
        },
      )
      await recordModeratorAction(
        systemUserId,
        {
          actionType: 'remove',
          communityId: change?.community_id ?? null,
          postId,
          reportId,
        },
        { query },
      )
      if (post.created_by_id) {
        await createPostRemovedNotification(post.created_by_id, postId, query)
      }
    }
    await query.commit()
    return !post.rejected_at
  } catch (err) {
    if (isHttpError(err) && (err.status === 404 || err.status === 409)) return false
    throw err
  }
}
