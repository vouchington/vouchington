import type { ModerationTrainingEvidence } from '@services/moderation-training/types'
import { actionPendingPostReports } from '@services/moderation-reports/close-pending'
import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type PublicationReviewAction = 'approve' | 'reject' | 'unpublish' | 'restore' | 'hold'

export async function recordPublicationReviewChange(
  query: TransactionQuery,
  input: {
    communityId: string
    postId: string
    actorUserId: string
    action: PublicationReviewAction
    alreadyUnpublished?: boolean
    closeReports?: { trainingEvidence: ModerationTrainingEvidence }
    platformOverride?: boolean
    reasonCode?: string
    privateNote?: string
  },
) {
  const { rows } = await write<{ id: string; post_author_user_id: string | null }>(
    sql`/* recordPublicationReviewChange */
      INSERT INTO community_post_review_changes (
        community_id, post_id, changed_by_id, change_type, is_platform_override, reason_code, private_note
      ) VALUES (
        ${input.communityId}, ${input.postId}, ${input.actorUserId}, ${input.action},
        ${input.platformOverride ?? false}, ${input.reasonCode ?? null}, ${input.privateNote ?? null}
      ) RETURNING id, post_author_user_id`,
    { query },
  )
  const change = rows[0]
  const authorId = change?.post_author_user_id
  const canResolve = input.platformOverride || authorId !== input.actorUserId
  if (
    input.closeReports &&
    canResolve &&
    (input.action === 'reject' || input.action === 'unpublish')
  ) {
    await actionPendingPostReports(
      query,
      input.postId,
      input.actorUserId,
      'community',
      input.closeReports.trainingEvidence,
    )
  }
  if (input.action === 'unpublish' && !input.alreadyUnpublished && authorId) {
    const { createPostRemovedNotification } =
      await import('@services/notifications/create-post-removed-notification')
    await createPostRemovedNotification(authorId, input.postId, {
      query,
      changeId: change.id,
      communityId: input.communityId,
    })
  }
}
