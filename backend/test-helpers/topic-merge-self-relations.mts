import { beginTransaction, write } from '@data-stores/psql'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

export async function seedTopicMergeVotedRelatedTopics(
  childId: string,
  parentId: string,
  voterId: string,
) {
  const { rows } = await write<{ id: string }>(
    `/* seedTopicMergeVotedRelatedTopics */
    INSERT INTO relation__topic__related__topic (subject_id, object_id)
    VALUES ($1::uuid, $2::uuid) RETURNING id`,
    [childId, parentId],
  )
  const relationId = rows[0]!.id
  const { rows: voteRows } = await write<{ id: string }>(
    `/* seedTopicMergeVotedRelatedTopics vote */
    INSERT INTO relation__topic__related__topic__votes (subject_id, entity_relation_id, user_id, score)
    VALUES ($1::uuid, $2::uuid, $3::uuid, 1) RETURNING id`,
    [childId, relationId, voterId],
  )
  return { relationId, voteId: voteRows[0]!.id }
}

export async function withHeldTopicMergeTopicRow<T>(
  topicId: string,
  whileLocked: (holderProcessId: number) => Promise<T>,
): Promise<T> {
  await using query = await beginTransaction()
  await query(
    `/* withHeldTopicMergeTopicRow */ SELECT id FROM topics WHERE id = $1::uuid FOR UPDATE`,
    [topicId],
  )
  const holderProcessId = await getTestPostgresBackendProcessId(query)
  return await whileLocked(holderProcessId)
}
