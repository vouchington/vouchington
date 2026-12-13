import type { TransactionQuery } from '@data-stores/psql'
import { TOPIC_MERGE_SUBTYPE_TABLES } from './merge-reference-inventory.mts'

/** The destination subtype must exist before any subtype-FK child is repointed. */
export async function createTopicMergeDestinationSubtype(
  query: TransactionQuery,
  position: number,
  sourceId: string,
  destinationId: string,
): Promise<void> {
  const table = TOPIC_MERGE_SUBTYPE_TABLES[position]
  if (!table) return
  // The lifetime target has a unique incoming owner. Clear the source's outgoing edge only
  // when copying its attributes; all incoming children move in their separate bounded pass.
  await query(
    table === 'card_topics'
      ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT bank_topic_id, brand_topic_id, created_at, updated_at, annual_fee_minor_units, currency_code FROM card_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO card_topics (topic_id, bank_topic_id, brand_topic_id, created_at, updated_at, annual_fee_minor_units, currency_code)
    SELECT $2::uuid, source.bank_topic_id, source.brand_topic_id, source.created_at, source.updated_at, source.annual_fee_minor_units, source.currency_code FROM source
    ON CONFLICT (topic_id) DO NOTHING`
      : table === 'experience_topics'
        ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT template_key FROM experience_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO experience_topics (topic_id, template_key)
    SELECT $2::uuid, source.template_key FROM source
    ON CONFLICT (topic_id) DO NOTHING`
        : table === 'fediverse_instance_topics'
          ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT software, protocol, nodeinfo_software_version, total_users, monthly_active_users, is_open_for_registrations, nodeinfo_raw, integration_status, created_at, updated_at FROM fediverse_instance_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO fediverse_instance_topics (topic_id, software, protocol, nodeinfo_software_version, total_users, monthly_active_users, is_open_for_registrations, nodeinfo_raw, integration_status, created_at, updated_at)
    SELECT $2::uuid, source.software, source.protocol, source.nodeinfo_software_version, source.total_users, source.monthly_active_users, source.is_open_for_registrations, source.nodeinfo_raw, source.integration_status, source.created_at, source.updated_at FROM source
    ON CONFLICT (topic_id) DO NOTHING`
          : table === 'referral_program_topics'
            ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT company_topic_id, enabled_at, disabled_at, created_at, updated_at FROM referral_program_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO referral_program_topics (topic_id, company_topic_id, enabled_at, disabled_at, created_at, updated_at)
    SELECT $2::uuid, source.company_topic_id, source.enabled_at, source.disabled_at, source.created_at, source.updated_at FROM source
    ON CONFLICT (topic_id) DO NOTHING`
            : table === 'retailer_topics'
              ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT created_at, updated_at FROM retailer_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO retailer_topics (topic_id, created_at, updated_at)
    SELECT $2::uuid, source.created_at, source.updated_at FROM source
    ON CONFLICT (topic_id) DO NOTHING`
              : table === 'rewards_program_status_topics'
                ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT lifetime_version_id, order_index, created_at, updated_at FROM rewards_program_status_topics WHERE topic_id = $1::uuid LIMIT 1
  ), cleared AS (
    UPDATE rewards_program_status_topics SET lifetime_version_id = NULL WHERE topic_id = $1::uuid
      AND NOT EXISTS(SELECT 1 FROM rewards_program_status_topics WHERE topic_id = $2::uuid) RETURNING 1
  ) INSERT INTO rewards_program_status_topics (topic_id, lifetime_version_id, order_index, created_at, updated_at)
    SELECT $2::uuid, CASE WHEN source.lifetime_version_id = $1::uuid THEN $2::uuid ELSE source.lifetime_version_id END, source.order_index, source.created_at, source.updated_at FROM source
    WHERE (SELECT count(*) FROM cleared) >= 0
    ON CONFLICT (topic_id) DO NOTHING`
                : table === 'rewards_program_topics'
                  ? `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT company_topic_id, created_at, updated_at FROM rewards_program_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO rewards_program_topics (topic_id, company_topic_id, created_at, updated_at)
    SELECT $2::uuid, source.company_topic_id, source.created_at, source.updated_at FROM source
    ON CONFLICT (topic_id) DO NOTHING`
                  : `/* createTopicMergeDestinationSubtype */ WITH source AS MATERIALIZED (
    SELECT is_foreign_transaction, default_spending_frequency, created_at, updated_at FROM spending_category_topics WHERE topic_id = $1::uuid LIMIT 1
  ) INSERT INTO spending_category_topics (topic_id, is_foreign_transaction, default_spending_frequency, created_at, updated_at)
    SELECT $2::uuid, source.is_foreign_transaction, source.default_spending_frequency, source.created_at, source.updated_at FROM source
    ON CONFLICT (topic_id) DO NOTHING`,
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
