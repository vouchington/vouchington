import type { TransactionQuery } from '@data-stores/psql'
import type { Topic } from '@voucha/types/entities/topic'
import { upsertTopicAttributes } from './upsert-attributes.mts'

/**
 * Members' valuations and statuses reference the attributes row, not the topic, so the row has to
 * exist before staff first edit it. Referral programs are left out: their row turns the program on.
 */
export async function ensureTopicTypeAttributes(
  topicId: string,
  topicType: Topic['topic_type'],
  query: TransactionQuery,
): Promise<void> {
  if (topicType === 'rewards_program')
    await upsertTopicAttributes('rewards_program_topics', topicId, [], [], { query })
  if (topicType === 'rewards_program_status')
    await upsertTopicAttributes('rewards_program_status_topics', topicId, [], [], { query })
}
