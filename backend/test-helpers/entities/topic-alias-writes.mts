import { invalidateTestTopics } from './topics/invalidate.mts'
import { write, type QueryOptions } from '@data-stores/psql'

export async function createTestTopicAliasForCategoryMapping(
  {
    alias,
    topicId = null,
  }: {
    alias: string
    topicId?: string | null
  },
  options?: QueryOptions,
): Promise<string> {
  const { rows } = await write<{ id: string }>(
    `/* createTestTopicAliasForCategoryMapping */
      INSERT INTO topic_aliases (topic_id, alias)
      VALUES ($1, $2)
      RETURNING id`,
    [topicId, alias],
    options,
  )
  // A caller supplying its own transaction invalidates after commit.
  if (!options?.query && topicId) await invalidateTestTopics(topicId, alias)
  return rows[0]!.id
}

export async function updateTestTopicAliasCategoryMappingOwner(
  topicAliasId: string,
  topicId: string | null,
): Promise<void> {
  const { rows } = await write<{ alias: string; topic_id: string | null }>(
    `/* updateTestTopicAliasCategoryMappingOwner */
      UPDATE topic_aliases
      SET topic_id = $1
      WHERE id = $2 RETURNING OLD.alias, OLD.topic_id`,
    [topicId, topicAliasId],
  )
  for (const row of rows) await invalidateTestTopics(row.alias, row.topic_id, topicId)
}

export async function setTestTopicAliasUnlinkPending(
  topicAliasId: string,
  topicId: string,
): Promise<void> {
  const { rows } = await write<{ alias: string; topic_id: string | null }>(
    `/* setTestTopicAliasUnlinkPending */
      UPDATE topic_aliases
      SET topic_id = NULL,
          unlink_topic_id = $2,
          unlink_requested_at = CURRENT_TIMESTAMP
      WHERE id = $1 RETURNING OLD.alias, OLD.topic_id`,
    [topicAliasId, topicId],
  )
  for (const row of rows) await invalidateTestTopics(row.alias, row.topic_id, topicId)
}

export async function deleteTestTopicAliasForCategoryMapping(topicAliasId: string): Promise<void> {
  const { rows } = await write<{ alias: string; topic_id: string | null }>(
    `/* deleteTestTopicAliasForCategoryMapping */
      DELETE FROM topic_aliases
      WHERE id = $1 RETURNING alias, topic_id`,
    [topicAliasId],
  )
  for (const row of rows) await invalidateTestTopics(row.alias, row.topic_id)
}
