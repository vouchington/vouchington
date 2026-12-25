import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import type { Topic } from '@voucha/types/entities/topic'
import sql from 'sql-template-strings'

/**
 * Members' valuations and statuses reference the attributes row, not the topic, so the row has to
 * exist before staff first edit it. A fediverse server keeps its block there. Referral programs are left out: their row turns the program on.
 */
export async function ensureTopicTypeAttributes(
  topicId: string,
  topicType: Topic['topic_type'],
  query: TransactionQuery,
): Promise<void> {
  if (topicType === 'rewards_program')
    await query(sql`/* ensureTopicTypeAttributes */
      INSERT INTO rewards_program_topics (topic_id) VALUES (${topicId})
      ON CONFLICT (topic_id) DO NOTHING`)
  if (topicType === 'rewards_program_status')
    await query(sql`/* ensureTopicTypeAttributes */
      INSERT INTO rewards_program_status_topics (topic_id) VALUES (${topicId})
      ON CONFLICT (topic_id) DO NOTHING`)
  if (topicType === 'fediverse_instance')
    await query(sql`/* ensureTopicTypeAttributes */
      INSERT INTO fediverse_instance_topics (topic_id) VALUES (${topicId})
      ON CONFLICT (topic_id) DO NOTHING`)
  if (topicType === 'rewards_program' || topicType === 'rewards_program_status')
    registerPostCommitAction(query, () => invalidate.topic_attributes(topicId))
}
