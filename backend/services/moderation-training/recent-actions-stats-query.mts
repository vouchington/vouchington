import sql from 'sql-template-strings'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import type { SearchRecentAutomodActionsOptions } from './types.mts'
import { buildRecentAutomodActionsQuery } from './recent-actions-query.mts'

export function buildRecentAutomodActionsStatsQuery(
  communityId: string,
  options: SearchRecentAutomodActionsOptions,
) {
  const windowHours = options.windowHours ?? 48
  const sourceType = options.sourceType ?? null
  const agentSlug = options.agentSlug ?? null
  const maxConfidence = options.maxConfidence ?? null
  const postType = options.postType ?? null
  const baseQuery = buildRecentAutomodActionsQuery(communityId, options)
  const query = sql`/* searchRecentAutomodActions:stats */
    WITH filtered_actions AS (
      `.append(baseQuery).append(sql`
    ),
    window_cutoff AS (
      SELECT NOW() - (${windowHours}::text || ' hours')::interval AS cutoff_at
    ),
    historical_false_positives AS (
      SELECT
        mtf.source_type,
        mtf.post_id,
        mtf.agent_moderation_id,
        mtf.input_sha256`)
  if (maxConfidence !== null) {
    query.append(sql`,
        CASE
          WHEN mtf.source_type IN ('agent_moderation', 'community_prompt')
            AND NULLIF(am.results->>'confidence_score', '') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
            THEN (am.results->>'confidence_score')::double precision
          WHEN mtf.source_type = 'spam_detection'
            THEN NULLIF(spam_disposition.evidence->>'composite_score', '')::double precision
          ELSE NULL
        END AS confidence_score`)
  }
  query.append(sql`
      FROM moderation_training_feedbacks mtf`)
  if (postType !== null)
    query.append(sql`
      LEFT JOIN posts p ON p.id = mtf.post_id`)
  if (maxConfidence !== null) {
    query.append(sql`
      LEFT JOIN post_moderation_versions spam_version
        ON spam_version.post_id = mtf.post_id
       AND spam_version.content_sha256 = mtf.input_sha256
       AND spam_version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      LEFT JOIN LATERAL (
        SELECT evidence
        FROM post_moderation_dispositions
        WHERE version_id = spam_version.id
          AND source = 'spam_detection'
        ORDER BY id DESC
        LIMIT 1
      ) spam_disposition ON true`)
  }
  if (agentSlug !== null || maxConfidence !== null) {
    query.append(sql`
      LEFT JOIN agent_moderations am
        ON am.id = mtf.agent_moderation_id AND am.post_id = mtf.post_id`)
  }
  if (agentSlug !== null) {
    query.append(sql`
      LEFT JOIN moderator_agents mod ON mod.agent_id = am.agent_id`)
  }
  query.append(sql`
      CROSS JOIN window_cutoff cutoff
      WHERE mtf.community_id = ${communityId}
        AND mtf.event_type = 'automod_reviewed'
        AND mtf.label = 'false_positive'
        AND mtf.source_type IN ('agent_moderation', 'openai_omni', 'spam_detection', 'community_prompt')
        AND mtf.id >= fn_min_uuidv7(
          date_trunc('milliseconds', cutoff.cutoff_at) +
          CASE WHEN date_trunc('milliseconds', cutoff.cutoff_at) < cutoff.cutoff_at
            THEN INTERVAL '1 millisecond' ELSE INTERVAL '0 milliseconds' END
        )`)
  if (sourceType !== null)
    query.append(sql`
        AND mtf.source_type::text = ${sourceType}`)
  if (agentSlug !== null)
    query.append(sql`
        AND mod.slug = ${agentSlug}`)
  if (postType !== null)
    query.append(sql`
        AND p.post_type::text = ${postType}`)
  query.append(sql`
    ),
    historical_stats AS (
      SELECT COUNT(*) AS false_positive_count
      FROM historical_false_positives hfp
      WHERE true`)
  if (maxConfidence !== null) {
    query.append(sql`
        AND (hfp.confidence_score IS NULL OR hfp.confidence_score <= ${maxConfidence})`)
  }
  query.append(sql`
        AND NOT EXISTS (
          SELECT 1
          FROM filtered_actions fa
          WHERE fa.source_type = hfp.source_type
            AND (
              (hfp.source_type IN ('agent_moderation', 'community_prompt')
                AND fa.agent_moderation_id = hfp.agent_moderation_id)
              OR (hfp.source_type IN ('openai_omni', 'spam_detection')
                AND fa.post_id = hfp.post_id
                AND fa.input_sha256 = hfp.input_sha256)
            )
        )
    )
    SELECT
      COUNT(*) + (SELECT false_positive_count FROM historical_stats) AS total_count,
      COUNT(*) FILTER (WHERE feedback_label = 'false_positive') + (SELECT false_positive_count FROM historical_stats) AS false_positive_count
    FROM filtered_actions
  `)
  return query
}
