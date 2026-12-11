import type { TransactionQuery } from '@data-stores/psql'
import { recordPostPublicationChanges } from '@services/post-publication'

/** Move or collapse a bounded rating page and invalidate proof for each changed review. */
export async function processTopicMergeReviewRatingPage(
  query: TransactionQuery,
  sourceId: string,
  destinationId: string,
  limit: number,
): Promise<number> {
  // Proof verification and rating writers lock the same post before inspecting its proof token.
  // A short timeout lets the queued merge retry rather than hold its checkpoint indefinitely.
  await query(
    `/* topicMergeReviewRatingLockTimeout */ SELECT set_config('lock_timeout', '500ms', true)`,
  )
  // lock-reason: prevents: a verified proof or downloaded token surviving a concurrent rating merge; writer: verifyPostProof, uploadPostProof and post rating mutations.
  const { rows: posts } = await query<{ id: string }>(
    `/* topicMergeReviewRatingPage:lockPosts */
      SELECT p.id FROM posts p
      WHERE p.id IN (
        SELECT rating.post_id FROM post_review_topic_ratings rating
        WHERE rating.topic_id = $1::uuid ORDER BY rating.post_id LIMIT $2
      ) ORDER BY p.id FOR NO KEY UPDATE OF p`,
    [sourceId, limit],
  )
  if (posts.length === 0) return 0
  const postIds = posts.map(post => post.id)
  const { rows: changed } = await query<{ post_id: string }>(
    `/* topicMergeReviewRatingPage:mutate */
      WITH removed AS (
        DELETE FROM post_review_topic_ratings source
        WHERE source.topic_id = $1::uuid AND source.post_id = ANY($3::uuid[])
          AND EXISTS (SELECT 1 FROM post_review_topic_ratings destination
            WHERE destination.post_id = source.post_id AND destination.topic_id = $2::uuid)
        RETURNING source.post_id
      ), moved AS (
        UPDATE post_review_topic_ratings source SET topic_id = $2::uuid
        WHERE source.topic_id = $1::uuid AND source.post_id = ANY($3::uuid[])
          AND NOT EXISTS (SELECT 1 FROM post_review_topic_ratings destination
            WHERE destination.post_id = source.post_id AND destination.topic_id = $2::uuid)
        RETURNING source.post_id
      ) SELECT post_id FROM removed UNION ALL SELECT post_id FROM moved`,
    [sourceId, destinationId, postIds],
  )
  const changedIds = changed.map(row => row.post_id)
  if (changedIds.length > 0) {
    await query(
      `/* topicMergeReviewRatingPage:invalidateProof */ UPDATE post_proofs
      SET review_token = uuidv7(), verified_at = NULL, verified_by_id = NULL
      WHERE post_id = ANY($1::uuid[])`,
      [changedIds],
    )
    await recordPostPublicationChanges(
      query,
      'post_ratings_changed',
      changedIds.map(postId => ({ postId, impactedTopicIds: [sourceId, destinationId] })),
    )
  }
  return changedIds.length
}
