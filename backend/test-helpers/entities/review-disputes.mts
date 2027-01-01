import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import type { ReviewDisputeReason } from '@ts-shared/utils/moderation-catalogs'

type ReviewDisputeSubjectMutation = { disputeId: string } & (
  | { postId: string }
  | { topicId: string }
  | { disputedRating: number }
)

export async function insertTestReviewDispute(input: {
  postId: string
  topicId: string
  disputantUserId: string
  reason?: ReviewDisputeReason
  claimText?: string
  createdAt?: Date
  lifecycleCreatedAt?: Date
  recordLifecycle?: boolean
}): Promise<string> {
  const reason = input.reason ?? 'other'
  const claimText = input.claimText ?? 'Test review dispute fixture.'
  const fixtureId = input.createdAt ? uuidv7({ msecs: input.createdAt.getTime() }) : null
  const eventId = input.lifecycleCreatedAt
    ? uuidv7({ msecs: input.lifecycleCreatedAt.getTime() })
    : null
  const { rows } = await write<{ id: string }>(sql`/* insertTestReviewDispute */
    WITH ids AS (
      SELECT COALESCE(${fixtureId}::uuid, uuidv7()) AS dispute_id
    ),
    inserted_dispute AS (
      INSERT INTO review_disputes (
        id, post_id, topic_id, disputed_rating, disputant_user_id, reason, claim_text, lifecycle_revision_token
      )
      SELECT
        ids.dispute_id,
        ${input.postId},
        ${input.topicId},
        rating.rating,
        ${input.disputantUserId},
        ${reason},
        ${claimText},
        CASE WHEN ${input.recordLifecycle ?? true} THEN COALESCE(${eventId}::uuid, uuidv7()) END
      FROM ids
      JOIN post_review_topic_ratings rating
        ON rating.post_id = ${input.postId}
        AND rating.topic_id = ${input.topicId}
      RETURNING id, lifecycle_revision_token
    ),
    inserted_change AS (
      INSERT INTO review_dispute_lifecycle_changes (
        id, review_dispute_id, change_type, changed_by_id, metadata
      )
      SELECT
        inserted_dispute.lifecycle_revision_token,
        inserted_dispute.id,
        'create',
        ${input.disputantUserId},
        '{}'::jsonb
      FROM inserted_dispute
      WHERE inserted_dispute.lifecycle_revision_token IS NOT NULL
    )
    SELECT id FROM inserted_dispute
  `)
  const disputeId = rows[0]?.id
  if (!disputeId) throw new Error('Review rating not found for test dispute')
  return disputeId
}

export async function hardDeleteTestReviewDispute(id: string): Promise<void> {
  await write(sql`/* hardDeleteTestReviewDispute */
    DELETE FROM review_disputes WHERE id = ${id}::uuid
  `)
}

export async function updateTestReviewDisputeSubject(
  input: ReviewDisputeSubjectMutation,
): Promise<void> {
  const query = sql`/* updateTestReviewDisputeSubject */
    UPDATE review_disputes SET`
  if ('postId' in input) {
    query.append(sql` post_id = ${input.postId}`)
  } else if ('topicId' in input) {
    query.append(sql` topic_id = ${input.topicId}`)
  } else {
    query.append(sql` disputed_rating = ${input.disputedRating}`)
  }
  query.append(sql` WHERE id = ${input.disputeId}`)
  await write(query)
}

/** Marks a dispute decided and its approved public response delivered, as the moderators do. */
export async function sendTestReviewDisputeResponse(input: {
  disputeId: string
  publicResponse: string
  resolutionAction?: 'no_action' | 'remove' | 'annotate' | 'dismiss'
}): Promise<void> {
  await write(sql`/* sendTestReviewDisputeResponse */
    UPDATE review_disputes
    SET public_response = ${input.publicResponse},
        approved_at = CURRENT_TIMESTAMP,
        sent_at = CURRENT_TIMESTAMP,
        resolved_at = CURRENT_TIMESTAMP,
        resolution_action = ${input.resolutionAction ?? 'no_action'}
    WHERE id = ${input.disputeId}
  `)
}
