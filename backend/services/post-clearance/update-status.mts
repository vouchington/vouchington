import sql from 'sql-template-strings'
import assert from 'http-assert'
import { beginTransaction } from '@data-stores/psql'
import { agentModerationMarksProblemSql } from '@data-stores/psql/agent-moderation-sql'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { invalidate } from '@services/entity-cache/invalidate'
import {
  recordModerationTrainingFeedback,
  type ModerationTrainingEvidence,
} from '@services/moderation-training'
import { moderationReportBelongsToPost } from '@services/moderation-reports/get-by-id'
import { recordModeratorAction } from '@services/moderator-actions'
import { setPostClearanceStatus, type ClearanceDecisionContext } from './set-status.mts'
import { CLEARANCE_MODLOG_ACTIONS } from './status-constants.mts'
import { getClearanceTrainingLabel } from './training-label.mts'
import type { ClearanceStatus } from './types.mts'

export {
  restorePostClearanceStatus,
  setPostClearanceStatus,
  type ClearanceDecisionContext,
} from './set-status.mts'

export async function updateClearanceStatus(
  postId: string,
  status: ClearanceStatus,
  updatedById: string | undefined,
  trainingEvidence: ModerationTrainingEvidence,
  decision: ClearanceDecisionContext = {},
): Promise<void> {
  await using transaction = await beginTransaction()
  const { rows: beforeRows } = await transaction<{
    author_id: string | null
    rejected_at: Date | null
    in_review_at: Date | null
    automated_moderation_signal: boolean
  }>(
    sql`/* updateClearanceStatus:previousState */
      SELECT rejected_at, in_review_at,
        CASE WHEN deleted_at IS NULL THEN created_by_id END AS author_id,
        EXISTS (
          SELECT 1
          FROM post_moderation_versions pmv
          JOIN post_moderation_dispositions pmd ON pmd.version_id = pmv.id
          WHERE pmv.post_id = posts.id
            AND pmv.content_sha256 = posts.llm_moderation_content_sha256
            AND pmd.disposition IN ('review', 'reject')
        ) OR EXISTS (
          SELECT 1
          FROM agent_moderations am
          WHERE am.post_id = posts.id
            -- An Approve rule match says the post passed.
            AND `.append(agentModerationMarksProblemSql()).append(sql`
            AND am.deleted_at IS NULL
        ) AS automated_moderation_signal
      FROM posts
      WHERE id = ${postId}
      LIMIT 1`),
  )
  const previousState = beforeRows[0]
  if (decision.reportId) {
    assert(
      await moderationReportBelongsToPost(transaction, decision.reportId, postId),
      422,
      'report_id does not belong to this post',
    )
  }
  const change = await setPostClearanceStatus(
    postId,
    status,
    updatedById,
    { query: transaction },
    {},
    decision,
  )
  if (updatedById && change) {
    await recordModerationTrainingFeedback(
      {
        trainingEvidence,
        sourceType: 'community_review',
        eventType: 'manual_action_inferred',
        label: getClearanceTrainingLabel(status, previousState),
        labelConfidence: 0.7,
        humanAction: `clearance_${status}`,
        actorUserId: updatedById,
        communityId: change.community_id,
        postId,
        postClearanceChangeId: change.id,
        metadata: { clearance_status: status },
      },
      { query: transaction },
    )
  }
  if (status === 'rejected' && updatedById && change && previousState?.author_id) {
    const { createPostRemovedNotification } =
      await import('@services/notifications/create-post-removed-notification')
    await createPostRemovedNotification(previousState.author_id, postId, { query: transaction })
  }
  await transaction.commit()
  if (change) void enqueueRefreshTopHashtags()
  await invalidate.posts(postId)
  const actionType = CLEARANCE_MODLOG_ACTIONS[status]
  if (actionType && updatedById) {
    await recordModeratorAction(updatedById, {
      actionType,
      postId,
      communityId: change?.community_id ?? null,
      reportId: decision.reportId ?? null,
    })
  }
}
