import sql from 'sql-template-strings'
import type { QueryExecutor } from '@data-stores/psql/types'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import type { RecentAutomodActionSourceType } from './types.mts'

export async function hasOtherActiveAutomodSignals({
  query,
  ...input
}: {
  communityId: string
  postId: string
  sourceType: RecentAutomodActionSourceType
  sourceId: string
  inputSha256: Buffer | null
  query: QueryExecutor
}): Promise<boolean> {
  const { rows } = await query(sql`/* hasOtherActiveAutomodSignals */
    WITH active_signal AS (
      SELECT 'openai_omni'::moderation_training_source_types AS source_type,
        p.id AS post_id, NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256
      FROM posts p
      JOIN post_moderation_versions version
        ON version.post_id = p.id
       AND version.content_sha256 = p.llm_moderation_content_sha256
       AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      JOIN LATERAL (
        SELECT 1
        FROM (
          SELECT disposition
          FROM post_moderation_dispositions
          WHERE version_id = version.id AND source = 'openai_omni'
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition IN ('review', 'reject')
      ) disposition ON true
      WHERE p.id = ${input.postId}
        AND p.community_id = ${input.communityId}
        AND p.deleted_at IS NULL
        AND p.rejected_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM moderation_training_feedbacks mtf
          WHERE mtf.source_type = 'openai_omni'
            AND mtf.event_type = 'automod_reviewed'
            AND mtf.label = 'false_positive'
            AND mtf.post_id = p.id
            AND mtf.input_sha256 IS NOT DISTINCT FROM version.content_sha256
        )
      UNION ALL
      SELECT 'spam_detection'::moderation_training_source_types AS source_type,
        p.id AS post_id, NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256
      FROM posts p
      JOIN post_moderation_versions version
        ON version.post_id = p.id
       AND version.content_sha256 = p.llm_moderation_content_sha256
       AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      JOIN LATERAL (
        SELECT 1
        FROM (
          SELECT disposition
          FROM post_moderation_dispositions
          WHERE version_id = version.id AND source = 'spam_detection'
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition IN ('review', 'reject')
      ) disposition ON true
      WHERE p.id = ${input.postId}
        AND p.community_id = ${input.communityId}
        AND p.deleted_at IS NULL
        AND p.rejected_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM moderation_training_feedbacks mtf
          WHERE mtf.source_type = 'spam_detection'
            AND mtf.event_type = 'automod_reviewed'
            AND mtf.label = 'false_positive'
            AND mtf.post_id = p.id
            AND mtf.input_sha256 IS NOT DISTINCT FROM version.content_sha256
        )
      UNION ALL
      SELECT 'agent_moderation'::moderation_training_source_types AS source_type,
        p.id AS post_id, am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256
      FROM agent_moderations am
      JOIN posts p ON p.id = am.post_id
      LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      WHERE p.id = ${input.postId}
        AND p.community_id = ${input.communityId}
        AND p.deleted_at IS NULL
        AND am.is_flagged IS TRUE
        AND am.deleted_at IS NULL
        AND am.input_sha256 IS NOT DISTINCT FROM p.llm_moderation_content_sha256
        AND cap.id IS NULL
        AND (p.in_review_at IS NOT NULL OR p.rejected_at IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1
          FROM moderation_training_feedbacks mtf
          WHERE mtf.source_type = 'agent_moderation'
            AND mtf.event_type = 'automod_reviewed'
            AND mtf.label = 'false_positive'
            AND mtf.agent_moderation_id = am.id
        )
      UNION ALL
      SELECT 'community_prompt'::moderation_training_source_types AS source_type,
        p.id AS post_id, am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256
      FROM agent_moderations am
      JOIN posts p ON p.id = am.post_id
      JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      JOIN community_post_reviews cpr ON cpr.post_id = p.id AND cpr.community_id = cap.community_id
      WHERE p.id = ${input.postId}
        AND cap.community_id = ${input.communityId}
        AND p.deleted_at IS NULL
        AND am.is_flagged IS TRUE
        AND am.deleted_at IS NULL
        AND am.input_sha256 IS NOT DISTINCT FROM p.llm_moderation_content_sha256
        AND cpr.automod_action = 'unpublish'
        AND cpr.automod_flagged_content_sha256 = p.llm_moderation_content_sha256
        AND cpr.unpublished_at = cpr.automod_flagged_at
        AND NOT EXISTS (
          SELECT 1
          FROM agent_moderations newer_am
          JOIN community_agent_prompts newer_cap ON newer_cap.id = newer_am.prompt_id
          WHERE newer_am.post_id = am.post_id
            AND newer_cap.community_id = cap.community_id
            AND newer_am.is_flagged IS TRUE
            AND newer_am.deleted_at IS NULL
            AND newer_am.input_sha256 IS NOT DISTINCT FROM p.llm_moderation_content_sha256
            AND (newer_am.created_at, newer_am.id) > (am.created_at, am.id)
        )
        AND NOT EXISTS (
          SELECT 1
          FROM moderation_training_feedbacks mtf
          WHERE mtf.source_type = 'community_prompt'
            AND mtf.event_type = 'automod_reviewed'
            AND mtf.label = 'false_positive'
            AND mtf.agent_moderation_id = am.id
        )
    )
    SELECT 1
    FROM active_signal
    WHERE source_type <> ${input.sourceType}::moderation_training_source_types
      OR CASE
        WHEN source_type IN ('agent_moderation', 'community_prompt')
          THEN agent_moderation_id <> ${input.sourceId}::uuid
        ELSE post_id <> ${input.sourceId}::uuid
          OR input_sha256 IS DISTINCT FROM ${input.inputSha256}::bytea
      END
    LIMIT 1
  `)
  return rows.length > 0
}
