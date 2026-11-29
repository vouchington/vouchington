import sql from 'sql-template-strings'

export function communityPromptAutomodBranch(communityId: string, windowHours: number) {
  return communityPromptSelect().append(communityPromptFrom(communityId, windowHours))
}

function communityPromptSelect() {
  return sql`
      SELECT
        'community_prompt:' || am.id::text AS source_key,
        'community_prompt'::moderation_training_source_types AS source_type,
        p.id AS post_id,
        cap.community_id AS community_id,
        am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256,
        NULL::text AS moderator_slug,
        COALESCE(NULLIF(BTRIM(p.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(p.title), '') AS authored_title,
        p.declared_language,
        p.lingua_rs_detected_language,
        LEFT(p.markdown, 500) AS markdown_preview,
        p.post_type,
        p.root_post_id,
        p.created_at,
        cpr.unpublished_at AS action_at,
        CASE
          WHEN NULLIF(am.results->>'confidence_score', '') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
            THEN (am.results->>'confidence_score')::double precision
          ELSE NULL
        END AS confidence_score,
        am.is_flagged,
        CASE
          WHEN jsonb_typeof(am.results->'categories') = 'array' THEN am.results->'categories'
          ELSE '[]'::jsonb
        END AS categories,
        am.results AS model_output,
        'unpublished'::text AS current_state,
        latest_feedback.label AS feedback_label`
}

function communityPromptFrom(communityId: string, windowHours: number) {
  return sql`
      FROM agent_moderations am
      JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      JOIN posts p ON p.id = am.post_id
      JOIN community_post_reviews cpr ON cpr.post_id = p.id AND cpr.community_id = cap.community_id
      LEFT JOIN moderation_training_feedbacks latest_feedback
        ON latest_feedback.agent_moderation_id = am.id
       AND latest_feedback.source_type = 'community_prompt'
       AND latest_feedback.event_type = 'automod_reviewed'
       AND NOT EXISTS (
         SELECT 1
         FROM moderation_training_feedbacks newer_mtf
         WHERE newer_mtf.agent_moderation_id = latest_feedback.agent_moderation_id
           AND newer_mtf.source_type = 'community_prompt'
           AND newer_mtf.event_type = 'automod_reviewed'
           AND newer_mtf.id > latest_feedback.id
       )
      WHERE cap.community_id = ${communityId}
        AND am.is_flagged IS TRUE
        AND am.deleted_at IS NULL
        AND p.deleted_at IS NULL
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
            AND newer_am.id > am.id
        )
        AND cpr.unpublished_at >= NOW() - (${windowHours}::text || ' hours')::interval`
}

export function agentModerationAutomodBranch(communityId: string, windowHours: number) {
  return agentModerationSelect().append(agentModerationFrom(communityId, windowHours))
}

function agentModerationSelect() {
  return sql`
      SELECT
        'agent_moderation:' || am.id::text AS source_key,
        'agent_moderation'::moderation_training_source_types AS source_type,
        p.id AS post_id,
        p.community_id AS community_id,
        am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256,
        mod.slug AS moderator_slug,
        COALESCE(NULLIF(BTRIM(p.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(p.title), '') AS authored_title,
        p.declared_language,
        p.lingua_rs_detected_language,
        LEFT(p.markdown, 500) AS markdown_preview,
        p.post_type,
        p.root_post_id,
        p.created_at,
        COALESCE(p.in_review_at, p.rejected_at, am.created_at) AS action_at,
        CASE
          WHEN NULLIF(am.results->>'confidence_score', '') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
            THEN (am.results->>'confidence_score')::double precision
          ELSE NULL
        END AS confidence_score,
        am.is_flagged,
        CASE
          WHEN jsonb_typeof(am.results->'categories') = 'array' THEN am.results->'categories'
          ELSE '[]'::jsonb
        END AS categories,
        am.results AS model_output,
        CASE WHEN p.rejected_at IS NOT NULL THEN 'rejected' ELSE 'in_review' END::text AS current_state,
        latest_feedback.label AS feedback_label`
}

function agentModerationFrom(communityId: string, windowHours: number) {
  // Look up the slug by agent_id only after a moderation row qualifies.
  return sql`
      FROM agent_moderations am
      JOIN posts p ON p.id = am.post_id
      JOIN LATERAL (
        SELECT moderator.slug
        FROM moderator_agents moderator
        WHERE moderator.agent_id = am.agent_id
        LIMIT 1
      ) mod ON true
      LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      LEFT JOIN moderation_training_feedbacks latest_feedback
        ON latest_feedback.agent_moderation_id = am.id
       AND latest_feedback.source_type = 'agent_moderation'
       AND latest_feedback.event_type = 'automod_reviewed'
       AND NOT EXISTS (
         SELECT 1
         FROM moderation_training_feedbacks newer_mtf
         WHERE newer_mtf.agent_moderation_id = latest_feedback.agent_moderation_id
           AND newer_mtf.source_type = 'agent_moderation'
           AND newer_mtf.event_type = 'automod_reviewed'
           AND newer_mtf.id > latest_feedback.id
       )
      WHERE p.community_id = ${communityId}
        AND cap.id IS NULL
        AND am.is_flagged IS TRUE
        AND am.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND am.input_sha256 IS NOT DISTINCT FROM p.llm_moderation_content_sha256
        AND (p.in_review_at IS NOT NULL OR p.rejected_at IS NOT NULL)
        AND (
          p.in_review_at >= NOW() - (${windowHours}::text || ' hours')::interval
          OR (
            p.in_review_at IS NULL
            AND p.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval
          )
        )`
}
