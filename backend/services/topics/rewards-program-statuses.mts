import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import type { Topic } from './types.mts'
import { assertRewardsProgramStatusExists } from './validation.mts'
import { currentUserCanUpdateTopic } from './authorization.mts'
import { upsertTopicAttributes, type TopicAttributeRowMap } from './upsert-attributes.mts'

type RewardsProgramStatusAttributes = {
  lifetime_version_id?: string | null
  order_index?: number
}

export async function updateRewardsProgramStatusAttributes(
  currentUser: PrivateUser | null,
  topic: Topic,
  attributes: RewardsProgramStatusAttributes,
): Promise<TopicAttributeRowMap['rewards_program_status_topics'] | null> {
  assert(currentUser, 401, 'User not logged in')
  assert(currentUserCanUpdateTopic(currentUser), 403, 'Forbidden')
  assert(
    topic.topic_type === 'rewards_program_status',
    400,
    'Topic is not a rewards program status',
  )

  const effectiveRewardsProgramId = topic.rewards_program_id ?? null

  const columns: string[] = []
  const values: unknown[] = []

  if ('lifetime_version_id' in attributes) {
    if (attributes.lifetime_version_id != null) {
      const lifetimeStatus = await assertRewardsProgramStatusExists(
        attributes.lifetime_version_id,
        'lifetime_version_id',
      )
      assert(effectiveRewardsProgramId, 422, 'lifetime_version_id requires rewards_program_id')
      assert(
        lifetimeStatus.rewards_program_id === effectiveRewardsProgramId,
        422,
        'lifetime_version_id must reference a status from the same rewards program',
      )
      assert(
        attributes.lifetime_version_id !== topic.id,
        422,
        'lifetime_version_id cannot reference the same rewards program status',
      )
    }
    columns.push('lifetime_version_id')
    values.push(attributes.lifetime_version_id ?? null)
  }
  if ('order_index' in attributes) {
    assert(
      attributes.order_index !== null && attributes.order_index !== undefined,
      422,
      'order_index is required and must be an integer',
    )
    assert(Number.isInteger(attributes.order_index), 422, 'order_index must be an integer')
    columns.push('order_index')
    values.push(attributes.order_index)
  }

  return upsertTopicAttributes('rewards_program_status_topics', topic.id, columns, values)
}

/** A status can be either end of a lifetime link. A missing program never matches. */
export async function clearMismatchedLifetimeVersions(query: TransactionQuery, topicId: string) {
  const { rows } = await query<{ topic_id: string }>(sql`/* clearMismatchedLifetimeVersions */
   UPDATE rewards_program_status_topics AS status
   SET lifetime_version_id = NULL
   WHERE (status.topic_id = ${topicId} OR status.lifetime_version_id = ${topicId})
     AND status.lifetime_version_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM topics AS owner
       JOIN topics AS lifetime ON lifetime.id = status.lifetime_version_id
         AND lifetime.rewards_program_topic_id = owner.rewards_program_topic_id
       WHERE owner.id = status.topic_id
         AND owner.deleted_at IS NULL AND owner.merged_into_topic_id IS NULL
         AND lifetime.deleted_at IS NULL AND lifetime.merged_into_topic_id IS NULL
     )
   RETURNING status.topic_id
 `)
  if (rows.length) {
    const ids = rows.map(row => row.topic_id)
    registerPostCommitAction(query, () => invalidate.topic_attributes(...ids))
  }
}
