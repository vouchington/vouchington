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
  const { rows: page } = await query<{ post_id: string; locked_id: string | null }>(
    `/* topicMergeReviewRatingPage:lockPosts */
      WITH candidates AS MATERIALIZED (
        SELECT rating.post_id FROM post_review_topic_ratings rating
        WHERE rating.topic_id = $1::uuid ORDER BY rating.post_id LIMIT $2
      ), locked_posts AS MATERIALIZED (
        SELECT p.id FROM posts p JOIN candidates candidate ON candidate.post_id = p.id
        ORDER BY p.id FOR NO KEY UPDATE OF p
      )
      SELECT candidate.post_id, locked_posts.id AS locked_id
      FROM candidates candidate LEFT JOIN locked_posts ON locked_posts.id = candidate.post_id
      ORDER BY candidate.post_id`,
    [sourceId, limit],
  )
  if (page.length === 0) return 0
  const postIds = page.flatMap(row => (row.locked_id ? [row.locked_id] : []))
  // A selected post can be hard-deleted while the lock statement waits for it.
  if (postIds.length === 0) return page.length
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
  // A writer that committed while we waited can remove every selected rating.
  // Re-read the source page before advancing, because later ratings may remain.
  return page.length
}
