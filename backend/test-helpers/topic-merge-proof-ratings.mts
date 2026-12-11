import { write, type TransactionQuery } from '@data-stores/psql'

export async function seedTopicMergeProofRatings(
  postId: string,
  sourceId: string,
  destinationId: string,
  collision: boolean,
) {
  await write(
    `/* seedTopicMergeProofRatings */ INSERT INTO post_review_topic_ratings (post_id, topic_id, rating)
    SELECT $1::uuid, input.topic_id, input.rating FROM (VALUES ($2::uuid, 2::smallint), ($3::uuid, 5::smallint)) input(topic_id, rating)
    WHERE input.topic_id = $2::uuid OR $4::boolean`,
    [postId, sourceId, destinationId, collision],
  )
}

export async function getTopicMergeProofRatings(postId: string) {
  const { rows } = await write<{ topic_id: string; rating: number }>(
    '/* getTopicMergeProofRatings */ SELECT topic_id, rating FROM post_review_topic_ratings WHERE post_id = $1 ORDER BY topic_id',
    [postId],
  )
  return rows
}

export async function lockTopicMergeProofPostForTest(query: TransactionQuery, postId: string) {
  await query(
    '/* lockTopicMergeProofPostForTest */ SELECT id FROM posts WHERE id = $1 FOR NO KEY UPDATE',
    [postId],
  )
}

export async function hardDeleteTopicMergeProofPostForTest(
  query: TransactionQuery,
  postId: string,
) {
  await query('/* hardDeleteTopicMergeProofPostForTest */ DELETE FROM posts WHERE id = $1', [
    postId,
  ])
}
