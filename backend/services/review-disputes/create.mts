import {
  beginTransaction,
  registerPostCommitAction,
  withTransactionOptions,
  type QueryOptions,
  type TransactionQuery,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import onError from '@modules/on-error'
import type { CreateReviewDisputeInput } from './parse.mts'
import { currentUserCanDisputeReviewsOfTopic } from '@services/topic-claims/authorization'
import type { PrivateUser } from '@services/users/types'
import { getReviewDisputeByIdFromPrimary } from './get.mts'
import { admitReviewDisputeResolutionRun } from './resolution-runs.mts'
import type { ReviewDisputeResponse } from './types.mts'

/**
 * Files a dispute. With `queryOptions.query` it joins the caller's transaction, which then owns
 * the commit and the resolution enqueue after it; otherwise it runs and commits its own.
 */
export async function createReviewDispute(
  currentUser: PrivateUser,
  input: CreateReviewDisputeInput,
  queryOptions?: QueryOptions,
): Promise<{ dispute: ReviewDisputeResponse; isDuplicate: boolean }> {
  const run = (query: TransactionQuery) => insertReviewDispute(query, currentUser, input)
  if (queryOptions?.query) return withTransactionOptions(queryOptions, run)
  await using query = await beginTransaction()
  const result = await run(query)
  await query.commit()
  return result
}

async function insertReviewDispute(
  query: TransactionQuery,
  currentUser: PrivateUser,
  input: CreateReviewDisputeInput,
): Promise<{ dispute: ReviewDisputeResponse; isDuplicate: boolean }> {
  const getPostQuery = sql`/* createReviewDispute:getPost */
      SELECT p.id, p.post_type, p.deleted_at, selected_rating.topic_id
      FROM posts p
      LEFT JOIN LATERAL (
        SELECT prtr.topic_id
        FROM post_review_topic_ratings prtr
        WHERE prtr.post_id = p.id`
  if (input.topicId) {
    getPostQuery.append(sql` AND prtr.topic_id = ${input.topicId}`)
  }
  getPostQuery.append(sql`
        ORDER BY prtr.order_index, prtr.topic_id
        LIMIT 1
      ) selected_rating ON true
      WHERE p.id = ${input.postId}
      LIMIT 1
    `)
  const { rows: postRows } = await query(getPostQuery)
  const postRow = postRows[0] as
    | {
        id: string
        post_type: string
        deleted_at: Date | null
        topic_id: string | null
      }
    | undefined
  assert(postRow, 404, 'Post not found')
  assert(postRow.post_type === 'review', 422, 'Only review posts can be disputed')
  assert(!postRow.deleted_at, 410, 'Post has been deleted')
  assert(
    postRow.topic_id,
    422,
    input.topicId ? 'Review has no rating for the specified topic' : 'Review has no topic rating',
  )

  const topicId = postRow.topic_id
  const canDispute = await currentUserCanDisputeReviewsOfTopic(currentUser, topicId)
  assert(canDispute, 403, 'You must have a verified claim on this topic to file a dispute')

  // Seed the token on the new dispute so its first audit event needs no parent update.
  const { rows } = await query<{ id: string; inserted: boolean }>(sql`/* createReviewDispute */
    WITH upserted AS (
      INSERT INTO review_disputes (
        post_id, topic_id, disputed_rating, disputant_user_id, reason, claim_text,
        lifecycle_revision_token
      )
      SELECT
        post.id, rating.topic_id, rating.rating, ${currentUser.id}, ${input.reason},
        ${input.claimText}, uuidv7()
      FROM posts post
      JOIN post_review_topic_ratings rating ON rating.post_id = post.id
      WHERE post.id = ${input.postId}
        AND post.post_type = 'review'
        AND post.deleted_at IS NULL
        AND rating.topic_id = ${topicId}
      LIMIT 1
      ON CONFLICT (disputant_user_id, post_id, topic_id)
      WHERE resolved_at IS NULL
      DO UPDATE SET
        reason = EXCLUDED.reason,
        claim_text = EXCLUDED.claim_text
      RETURNING id, lifecycle_revision_token, (xmax = 0) AS inserted
    ),
    inserted_change AS (
      INSERT INTO review_dispute_lifecycle_changes (
        id,
        review_dispute_id,
        change_type,
        changed_by_id,
        metadata
      )
      SELECT
        upserted.lifecycle_revision_token,
        upserted.id,
        'create',
        ${currentUser.id},
        '{}'::jsonb
      FROM upserted
      WHERE upserted.inserted
    )
    SELECT id, inserted FROM upserted
  `)

  const row = rows[0]
  if (!row) {
    const { rows: currentPosts } = await query<{ post_type: string; deleted_at: Date | null }>(
      sql`/* createReviewDispute:unavailablePost */
        SELECT post_type, deleted_at FROM posts WHERE id = ${input.postId}`,
    )
    const currentPost = currentPosts[0]
    assert(currentPost, 404, 'Post not found')
    assert(currentPost.post_type === 'review', 422, 'Only review posts can be disputed')
    assert(!currentPost.deleted_at, 410, 'Post has been deleted')
    assert(row, 422, 'Review has no topic rating')
  }
  const result = { disputeId: row.id, isDuplicate: !row.inserted }

  if (!result.isDuplicate) {
    // The run commits with the dispute; the enqueue follows the commit, whoever owns it.
    const { runId } = await admitReviewDisputeResolutionRun(result.disputeId, query)
    registerPostCommitAction(query, async () =>
      enqueueDisputeResolutionAsync(result.disputeId, runId),
    )
  }
  const dispute = await getReviewDisputeByIdFromPrimary(result.disputeId, { query })
  assert(dispute, 500, 'Dispute disappeared after creation')
  return { dispute, isDuplicate: result.isDuplicate }
}

function enqueueDisputeResolutionAsync(disputeId: string, runId: string): void {
  import('@queues/ai-agents/enqueues/dispute-resolution')
    .then(({ enqueueDisputeResolution }) => {
      enqueueDisputeResolution(disputeId, runId)
    })
    .catch(onError)
}
