import type { TransactionQuery } from '@data-stores/psql'
import type { TOPIC_MERGE_SUBTYPE_TABLES } from './merge-reference-inventory.mts'

/**
 * Every rewards program and status gets a row when its topic is created. Until someone edits that
 * row it holds only defaults, so a merge replaces them with the source's settings.
 */
export async function fillUneditedTopicMergeDestination(
  query: TransactionQuery,
  table: (typeof TOPIC_MERGE_SUBTYPE_TABLES)[number],
  sourceId: string,
  destinationId: string,
): Promise<void> {
  if (table === 'rewards_program_topics')
    await query(
      `/* fillUneditedTopicMergeDestination programs */ UPDATE rewards_program_topics destination
      SET company_topic_id = source.company_topic_id
      FROM rewards_program_topics source
      WHERE source.topic_id = $1::uuid AND destination.topic_id = $2::uuid
        AND source.company_topic_id IS NOT NULL
        AND destination.company_topic_id IS NULL
        AND destination.created_at = destination.updated_at`,
      [sourceId, destinationId],
    )
  // Two statuses cannot share a lifetime version, so the source gives up its link first.
  if (table === 'rewards_program_status_topics')
    await query(
      `/* fillUneditedTopicMergeDestination statuses */ WITH settings AS MATERIALIZED (
        SELECT NULLIF(source.lifetime_version_id, $2::uuid) AS lifetime_version_id, source.order_index
        FROM rewards_program_status_topics source
        JOIN rewards_program_status_topics destination ON destination.topic_id = $2::uuid
        WHERE source.topic_id = $1::uuid
          AND (source.lifetime_version_id IS NOT NULL OR source.order_index <> 0)
          AND destination.lifetime_version_id IS NULL
          AND destination.order_index = 0
          AND destination.created_at = destination.updated_at
        LIMIT 1
      ), released AS (
        UPDATE rewards_program_status_topics SET lifetime_version_id = NULL
        WHERE topic_id = $1::uuid AND lifetime_version_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM settings)
        RETURNING 1
      )
      UPDATE rewards_program_status_topics destination
      SET lifetime_version_id = settings.lifetime_version_id, order_index = settings.order_index
      FROM settings
      WHERE destination.topic_id = $2::uuid AND (SELECT count(*) FROM released) >= 0`,
      [sourceId, destinationId],
    )
}
