import type { TransactionQuery } from '@data-stores/psql'
import { recordPostPublicationChanges } from '@services/post-publication'

type ProofTopicTable = 'post_review_topic_ratings' | 'post_experience_topics'

/** Move or collapse a bounded topic page and invalidate proof for each changed post. */
export async function processTopicMergePostTopicProofPage(
  query: TransactionQuery,
  table: ProofTopicTable,
  sourceId: string,
  destinationId: string,
  limit: number,
): Promise<number> {
  const isExperience = table === 'post_experience_topics'
  // Proof verification and post writers lock the same post before inspecting its proof token.
  // A short timeout lets the queued merge retry rather than hold its checkpoint indefinitely.
  await query(
    `/* topicMergePostTopicProofLockTimeout */ SELECT set_config('lock_timeout', '500ms', true)`,
  )
  // lock-reason: prevents: a verified proof or downloaded token surviving a concurrent topic merge; writer: verifyPostProof, uploadPostProof and post updates.
  const { rows: page } = await query<{ post_id: string; locked_id: string | null }>(
    `/* topicMergePostTopicProofPage:lockPosts */
      WITH candidates AS MATERIALIZED (
        (SELECT rating.post_id FROM post_review_topic_ratings rating
          WHERE NOT $3::boolean AND rating.topic_id = $1::uuid ORDER BY rating.post_id LIMIT $2)
        UNION ALL
        (SELECT tag.post_id FROM post_experience_topics tag
          WHERE $3::boolean AND tag.topic_id = $1::uuid ORDER BY tag.post_id LIMIT $2)
      ), locked_posts AS MATERIALIZED (
        SELECT p.id FROM posts p JOIN candidates candidate ON candidate.post_id = p.id
        ORDER BY p.id FOR NO KEY UPDATE OF p
      )
      SELECT candidate.post_id, locked_posts.id AS locked_id
      FROM candidates candidate LEFT JOIN locked_posts ON locked_posts.id = candidate.post_id
      ORDER BY candidate.post_id`,
    [sourceId, limit, isExperience],
  )
  if (page.length === 0) return 0
  const postIds = page.flatMap(row => (row.locked_id ? [row.locked_id] : []))
  // A selected post can be hard-deleted while the lock statement waits for it.
  if (postIds.length === 0) return page.length
  const { rows: changed } = await query<{ post_id: string }>(
    `/* topicMergePostTopicProofPage:mutate */
      WITH removed_rating AS (
        DELETE FROM post_review_topic_ratings source
        WHERE NOT $4::boolean AND source.topic_id = $1::uuid AND source.post_id = ANY($3::uuid[])
          AND EXISTS (SELECT 1 FROM post_review_topic_ratings destination
            WHERE destination.post_id = source.post_id AND destination.topic_id = $2::uuid)
        RETURNING source.post_id
      ), moved_rating AS (
        UPDATE post_review_topic_ratings source SET topic_id = $2::uuid
        WHERE NOT $4::boolean AND source.topic_id = $1::uuid AND source.post_id = ANY($3::uuid[])
          AND NOT EXISTS (SELECT 1 FROM post_review_topic_ratings destination
            WHERE destination.post_id = source.post_id AND destination.topic_id = $2::uuid)
        RETURNING source.post_id
      ), removed_experience AS (
        DELETE FROM post_experience_topics source
        WHERE $4::boolean AND source.topic_id = $1::uuid AND source.post_id = ANY($3::uuid[])
          AND EXISTS (SELECT 1 FROM post_experience_topics destination
            WHERE destination.post_id = source.post_id AND destination.topic_id = $2::uuid)
        RETURNING source.post_id
      ), moved_experience AS (
        UPDATE post_experience_topics source SET topic_id = $2::uuid
        WHERE $4::boolean AND source.topic_id = $1::uuid AND source.post_id = ANY($3::uuid[])
          AND NOT EXISTS (SELECT 1 FROM post_experience_topics destination
            WHERE destination.post_id = source.post_id AND destination.topic_id = $2::uuid)
        RETURNING source.post_id
      )
      SELECT post_id FROM removed_rating UNION ALL SELECT post_id FROM moved_rating
      UNION ALL SELECT post_id FROM removed_experience UNION ALL SELECT post_id FROM moved_experience`,
    [sourceId, destinationId, postIds, isExperience],
  )
  const changedIds = changed.map(row => row.post_id)
  if (changedIds.length > 0) {
    await query(
      `/* topicMergePostTopicProofPage:invalidateProof */ UPDATE post_proofs
      SET review_token = uuidv7(), verified_at = NULL, verified_by_id = NULL
      WHERE post_id = ANY($1::uuid[])`,
      [changedIds],
    )
    await recordPostPublicationChanges(
      query,
      isExperience ? 'post_topics_changed' : 'post_ratings_changed',
      changedIds.map(postId => ({ postId, impactedTopicIds: [sourceId, destinationId] })),
    )
  }
  // A writer that committed while we waited can remove every selected reference.
  // Re-read the source page before advancing, because later references may remain.
  return page.length
}
