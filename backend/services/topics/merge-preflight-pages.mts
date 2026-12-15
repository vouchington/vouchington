import type { TransactionQuery } from '@data-stores/psql'

// Each source scan is selected through its topic FK index, then every collision lookup is
// performed only for that materialized page. No outer LIMIT over an unbounded UNION.
const probes = [
  'user_referral_program_links',
  'individual_rewards_program_point_valuations',
  'retailer_countries',
  'referral_program_topic_link_validation_rule_sets',
] as const

export const topicMergeCompatibilityProbeCount = probes.length + 1

export async function processTopicMergeCompatibilityPage(
  query: TransactionQuery,
  sourceId: string,
  destinationId: string,
  position: number,
  cursor: string | null,
  limit: number,
): Promise<{ hasMore: boolean; cursor: string | null; errorCode: string | null }> {
  if (position === 0) {
    const { rows } = await query<{ error_code: string | null }>(
      `/* processTopicMergeCompatibilityPage identities */ SELECT CASE
        WHEN s.topic_type <> d.topic_type THEN 'topic_merge_type_conflict'
        -- no-mistakes-disable-next-line postgres-required-predicates: only merged topics can point to the source. Requiring merged_into_topic_id IS NULL here would allow A → B → C redirect chains.
        WHEN EXISTS (SELECT 1 FROM topics WHERE merged_into_topic_id = s.id AND deleted_at IS NULL LIMIT 1) THEN 'topic_merge_inbound_alias_conflict'
        WHEN EXISTS (SELECT 1 FROM topic_aliases WHERE alias = s.slug AND topic_id IS NOT NULL AND topic_id <> ALL(ARRAY[s.id,d.id]) LIMIT 1) THEN 'topic_merge_alias_conflict'
        WHEN EXISTS (SELECT 1 FROM rss_feeds WHERE topic_id = s.id AND deleted_at IS NULL LIMIT 1)
          AND EXISTS (SELECT 1 FROM rss_feeds WHERE topic_id = d.id AND deleted_at IS NULL LIMIT 1) THEN 'topic_merge_feed_conflict'
        WHEN EXISTS (SELECT 1 FROM rewards_program_status_topics a
          JOIN rewards_program_status_topics b ON b.lifetime_version_id = d.id
          WHERE a.lifetime_version_id = s.id AND a.topic_id <> s.id LIMIT 1)
          OR EXISTS (SELECT 1 FROM rewards_program_status_topics WHERE topic_id = d.id AND lifetime_version_id = s.id)
          OR EXISTS (SELECT 1 FROM rewards_program_status_topics status JOIN topics owner ON owner.id = status.topic_id
            WHERE status.lifetime_version_id = s.id AND status.topic_id <> s.id
              AND owner.deleted_at IS NULL AND owner.merged_into_topic_id IS NULL
              AND owner.rewards_program_topic_id IS DISTINCT FROM d.rewards_program_topic_id LIMIT 1)
          THEN 'topic_merge_lifetime_version_conflict'
        ELSE NULL END AS error_code FROM topics s JOIN topics d ON d.id = $2::uuid
        WHERE s.id = $1::uuid AND s.deleted_at IS NULL AND s.merged_into_topic_id IS NULL
          AND d.deleted_at IS NULL AND d.merged_into_topic_id IS NULL`,
      [sourceId, destinationId],
    )
    return { hasMore: false, cursor: null, errorCode: rows[0]!.error_code }
  }
  const probe = probes[position - 1]
  if (!probe) return { hasMore: false, cursor, errorCode: null }
  // Bind referral link scopes at execution to avoid a globally ordered ID or URL-only scan.
  // The two small reference ranges also defer their LIMIT to execution.
  const { rows } =
    cursor === null
      ? await query<{ key: string; conflict: boolean }>(
          probe === 'user_referral_program_links'
            ? `/* processTopicMergeCompatibilityPage references first */ WITH page AS MATERIALIZED (
            SELECT s.id, s.user_id, s.url_id, s.deleted_at FROM user_referral_program_links s
            WHERE s.referral_program_topic_id = (SELECT $1::uuid)
            ORDER BY s.id LIMIT $3
          ) SELECT s.id AS key, EXISTS(SELECT 1 FROM user_referral_program_links d
            WHERE d.referral_program_topic_id = (SELECT $2::uuid) AND d.user_id = s.user_id AND d.url_id = s.url_id AND d.deleted_at IS NULL AND s.deleted_at IS NULL) AS conflict
            FROM page s ORDER BY s.id`
            : probe === 'individual_rewards_program_point_valuations'
              ? `/* processTopicMergeCompatibilityPage references first */ WITH page AS MATERIALIZED (
            SELECT s.individual_id FROM individual_rewards_program_point_valuations s
            WHERE s.rewards_program_topic_id = $1::uuid
            ORDER BY s.individual_id LIMIT $3
          ) SELECT s.individual_id AS key, EXISTS(SELECT 1 FROM individual_rewards_program_point_valuations d
            WHERE d.rewards_program_topic_id = $2::uuid AND d.individual_id = s.individual_id ) AS conflict
            FROM page s ORDER BY s.individual_id`
              : probe === 'retailer_countries'
                ? `/* processTopicMergeCompatibilityPage references first */ WITH page AS MATERIALIZED (
            SELECT s.country_id FROM retailer_countries s
            WHERE s.retailer_topic_id = $1::uuid
            ORDER BY s.country_id LIMIT (SELECT $3::bigint)
          ) SELECT s.country_id AS key, EXISTS(SELECT 1 FROM retailer_countries d
            WHERE d.retailer_topic_id = $2::uuid AND d.country_id = s.country_id ) AS conflict
            FROM page s ORDER BY s.country_id`
                : `/* processTopicMergeCompatibilityPage references first */ WITH page AS MATERIALIZED (
            SELECT s.referral_program_link_validation_rule_set_id FROM referral_program_topic_link_validation_rule_sets s
            WHERE s.referral_program_topic_id = $1::uuid
            ORDER BY s.referral_program_link_validation_rule_set_id LIMIT (SELECT $3::bigint)
          ) SELECT s.referral_program_link_validation_rule_set_id AS key, EXISTS(SELECT 1 FROM referral_program_topic_link_validation_rule_sets d
            WHERE d.referral_program_topic_id = $2::uuid AND d.referral_program_link_validation_rule_set_id = s.referral_program_link_validation_rule_set_id ) AS conflict
            FROM page s ORDER BY s.referral_program_link_validation_rule_set_id`,
          [sourceId, destinationId, limit],
        )
      : await query<{ key: string; conflict: boolean }>(
          probe === 'user_referral_program_links'
            ? `/* processTopicMergeCompatibilityPage references continuation */ WITH page AS MATERIALIZED (
            SELECT s.id, s.user_id, s.url_id, s.deleted_at FROM user_referral_program_links s
            WHERE s.referral_program_topic_id = (SELECT $1::uuid) AND s.id > $3::uuid
            ORDER BY s.id LIMIT $4
          ) SELECT s.id AS key, EXISTS(SELECT 1 FROM user_referral_program_links d
            WHERE d.referral_program_topic_id = (SELECT $2::uuid) AND d.user_id = s.user_id AND d.url_id = s.url_id AND d.deleted_at IS NULL AND s.deleted_at IS NULL) AS conflict
            FROM page s ORDER BY s.id`
            : probe === 'individual_rewards_program_point_valuations'
              ? `/* processTopicMergeCompatibilityPage references continuation */ WITH page AS MATERIALIZED (
            SELECT s.individual_id FROM individual_rewards_program_point_valuations s
            WHERE s.rewards_program_topic_id = $1::uuid AND s.individual_id > $3::uuid
            ORDER BY s.individual_id LIMIT $4
          ) SELECT s.individual_id AS key, EXISTS(SELECT 1 FROM individual_rewards_program_point_valuations d
            WHERE d.rewards_program_topic_id = $2::uuid AND d.individual_id = s.individual_id ) AS conflict
            FROM page s ORDER BY s.individual_id`
              : probe === 'retailer_countries'
                ? `/* processTopicMergeCompatibilityPage references continuation */ WITH page AS MATERIALIZED (
            SELECT s.country_id FROM retailer_countries s
            WHERE s.retailer_topic_id = $1::uuid AND s.country_id > $3::smallint
            ORDER BY s.country_id LIMIT (SELECT $4::bigint)
          ) SELECT s.country_id AS key, EXISTS(SELECT 1 FROM retailer_countries d
            WHERE d.retailer_topic_id = $2::uuid AND d.country_id = s.country_id ) AS conflict
            FROM page s ORDER BY s.country_id`
                : `/* processTopicMergeCompatibilityPage references continuation */ WITH page AS MATERIALIZED (
            SELECT s.referral_program_link_validation_rule_set_id FROM referral_program_topic_link_validation_rule_sets s
            WHERE s.referral_program_topic_id = $1::uuid AND s.referral_program_link_validation_rule_set_id > $3::uuid
            ORDER BY s.referral_program_link_validation_rule_set_id LIMIT (SELECT $4::bigint)
          ) SELECT s.referral_program_link_validation_rule_set_id AS key, EXISTS(SELECT 1 FROM referral_program_topic_link_validation_rule_sets d
            WHERE d.referral_program_topic_id = $2::uuid AND d.referral_program_link_validation_rule_set_id = s.referral_program_link_validation_rule_set_id ) AS conflict
            FROM page s ORDER BY s.referral_program_link_validation_rule_set_id`,
          [sourceId, destinationId, cursor, limit],
        )
  return {
    hasMore: rows.length === limit,
    cursor: rows.at(-1)?.key ?? cursor,
    errorCode: rows.some(row => row.conflict) ? 'topic_merge_reference_conflict' : null,
  }
}
