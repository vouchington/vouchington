import type { TransactionQuery } from '@data-stores/psql'
import { TOPIC_MERGE_SUBTYPE_TABLES } from './merge-reference-inventory.mts'

const subtypeColumns: Record<(typeof TOPIC_MERGE_SUBTYPE_TABLES)[number], string[]> = {
  card_topics: [
    'bank_topic_id',
    'brand_topic_id',
    'created_at',
    'updated_at',
    'annual_fee_minor_units',
    'currency_code',
  ],
  experience_topics: ['template_key'],
  fediverse_instance_topics: [
    'software',
    'protocol',
    'nodeinfo_software_version',
    'total_users',
    'monthly_active_users',
    'is_open_for_registrations',
    'nodeinfo_raw',
    'integration_status',
    'created_at',
    'updated_at',
  ],
  referral_program_topics: [
    'company_topic_id',
    'enabled_at',
    'disabled_at',
    'created_at',
    'updated_at',
  ],
  retailer_topics: ['created_at', 'updated_at'],
  rewards_program_status_topics: ['lifetime_version_id', 'order_index', 'created_at', 'updated_at'],
  rewards_program_topics: ['company_topic_id', 'created_at', 'updated_at'],
  spending_category_topics: [
    'is_foreign_transaction',
    'default_spending_frequency',
    'created_at',
    'updated_at',
  ],
}

/**
 * Every rewards program and status gets a row when its topic is created. Until someone edits that
 * row it holds only defaults, so the source's settings replace them instead of being dropped.
 */
const uneditedDestination = {
  rewards_program_topics: {
    fields: ['company_topic_id'],
    isUnedited: `rewards_program_topics.company_topic_id IS NULL
      AND rewards_program_topics.created_at = rewards_program_topics.updated_at`,
  },
  rewards_program_status_topics: {
    fields: ['lifetime_version_id', 'order_index'],
    isUnedited: `rewards_program_status_topics.lifetime_version_id IS NULL
      AND rewards_program_status_topics.order_index = 0
      AND rewards_program_status_topics.created_at = rewards_program_status_topics.updated_at`,
  },
}

function resolveSubtypeConflict(table: (typeof TOPIC_MERGE_SUBTYPE_TABLES)[number]): string {
  if (table !== 'rewards_program_topics' && table !== 'rewards_program_status_topics')
    return 'DO NOTHING'
  const { fields, isUnedited } = uneditedDestination[table]
  const changed = fields.map(field => `EXCLUDED.${field} IS DISTINCT FROM ${table}.${field}`)
  return `DO UPDATE SET ${fields.map(field => `${field} = EXCLUDED.${field}`).join(', ')}
    WHERE ${isUnedited} AND (${changed.join(' OR ')})`
}

/** The destination subtype must exist before any subtype-FK child is repointed. */
export async function createTopicMergeDestinationSubtype(
  query: TransactionQuery,
  position: number,
  sourceId: string,
  destinationId: string,
): Promise<void> {
  const table = TOPIC_MERGE_SUBTYPE_TABLES[position]
  if (!table) return
  // Each subtype has its own projection. Seven copy the original updated_at on insert.
  // Literal branches would require dropping that timestamp under the trigger-column rule.
  const fields = subtypeColumns[table]
  const names = ['topic_id', ...fields]
  const projection = names.map(name =>
    name === 'topic_id'
      ? '$2::uuid'
      : name === 'lifetime_version_id'
        ? `CASE source.lifetime_version_id WHEN $1::uuid THEN $2::uuid
            WHEN $2::uuid THEN NULL ELSE source.lifetime_version_id END`
        : `source.${name}`,
  )
  // The lifetime target has a unique incoming owner. Clear the source's outgoing edge only
  // when copying its attributes; all incoming children move in their separate bounded pass.
  const clearLifetime =
    table === 'rewards_program_status_topics'
      ? `, cleared AS (
    UPDATE rewards_program_status_topics SET lifetime_version_id = NULL WHERE topic_id = $1::uuid
      AND NOT EXISTS(SELECT 1 FROM rewards_program_status_topics WHERE topic_id = $2::uuid
        AND NOT (${uneditedDestination.rewards_program_status_topics.isUnedited})) RETURNING 1
  )`
      : ''
  await query(
    `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT ${fields.join(', ')} FROM ${table} WHERE topic_id = $1::uuid LIMIT 1
  ) ${clearLifetime} INSERT INTO ${table} (${names.join(', ')})
    SELECT ${projection.join(', ')} FROM source
    ${clearLifetime ? 'WHERE (SELECT count(*) FROM cleared) >= 0' : ''}
    ON CONFLICT (topic_id) ${resolveSubtypeConflict(table)}`,
    [sourceId, destinationId],
  )
}

export async function deleteTopicMergeSourceSubtype(
  query: TransactionQuery,
  position: number,
  sourceId: string,
): Promise<void> {
  const table = TOPIC_MERGE_SUBTYPE_TABLES[position]
  if (table)
    await query(
      table === 'card_topics'
        ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM card_topics WHERE topic_id = $1::uuid`
        : table === 'experience_topics'
          ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM experience_topics WHERE topic_id = $1::uuid`
          : table === 'fediverse_instance_topics'
            ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM fediverse_instance_topics WHERE topic_id = $1::uuid`
            : table === 'referral_program_topics'
              ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM referral_program_topics WHERE topic_id = $1::uuid`
              : table === 'retailer_topics'
                ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM retailer_topics WHERE topic_id = $1::uuid`
                : table === 'rewards_program_status_topics'
                  ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM rewards_program_status_topics WHERE topic_id = $1::uuid`
                  : table === 'rewards_program_topics'
                    ? `/* deleteTopicMergeSourceSubtype */ DELETE FROM rewards_program_topics WHERE topic_id = $1::uuid`
                    : `/* deleteTopicMergeSourceSubtype */ DELETE FROM spending_category_topics WHERE topic_id = $1::uuid`,
      [sourceId],
    )
}
