import sql from 'sql-template-strings'
import {
  currentAgentFlagSql,
  platformAgentSignalSql,
  ruleDecisionSql,
  ruleLabelOnlyStandsSql,
  ruleRemovalStandsSql,
} from './automod-signal-conditions.mts'

export function communityPromptAutomodBranch(communityId: string, windowHours: number) {
  return communityPromptSelect().append(communityPromptFrom(communityId, windowHours))
}

function communityPromptSelect() {
  return sql`
      SELECT
        'community_prompt:' || am.id::text AS source_key,
        'community_prompt'::moderation_training_source_types AS source_type,
        post.id AS post_id,
        cap.community_id AS community_id,
        am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256,
        NULL::text AS moderator_slug,
        COALESCE(NULLIF(BTRIM(post.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(post.title), '') AS authored_title,
        post.declared_language,
        post.lingua_rs_detected_language,
        LEFT(post.markdown, 500) AS markdown_preview,
        post.post_type,
        CASE WHEN post.post_type = 'comment' AND root_post.id IS NOT NULL THEN '/' || CASE root_post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' WHEN 'topic_recommendation' THEN 'topic-recommendations' ELSE root_post.post_type::text END || '/' || root_post.id::text || '/comment/' || post.id::text WHEN post.post_type = 'topic_recommendation' THEN '/topic-recommendations/' || post.id::text || '/edit' ELSE '/' || CASE post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' ELSE post.post_type::text END || '/' || post.id::text END AS post_href,
        post.created_at,
        review.automod_flagged_at AS action_at,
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
        review.automod_action,
        CASE review.automod_action WHEN 'hold' THEN 'held' WHEN 'approve' THEN 'approved'
          ELSE 'unpublished' END::text AS current_state,
        latest_feedback.label AS feedback_label,
        (SELECT LEFT(rule_prompt.prompt, 200) FROM agent_prompts rule_prompt
          WHERE rule_prompt.id = am.prompt_id) AS rule_text`
}

function communityPromptFrom(communityId: string, windowHours: number) {
  return sql`
      FROM agent_moderations am
      JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      JOIN posts post ON post.id = am.post_id
      LEFT JOIN posts root_post ON root_post.id = post.root_post_id AND post.post_type = 'comment'
      JOIN community_post_reviews review ON review.post_id = post.id AND review.community_id = cap.community_id
      LEFT JOIN LATERAL (
        SELECT label
        FROM moderation_training_feedbacks mtf
        WHERE mtf.agent_moderation_id = am.id
          AND mtf.source_type = 'community_prompt'
          AND mtf.event_type = 'automod_reviewed'
        ORDER BY mtf.id DESC
        LIMIT 1
      ) latest_feedback ON true
      WHERE post.deleted_at IS NULL
        AND `
    .append(currentAgentFlagSql())
    .append(sql`
        AND ((`)
    .append(ruleRemovalStandsSql())
    .append(sql`) OR `)
    .append(ruleLabelOnlyStandsSql())
    .append(sql`)
        AND `)
    .append(ruleDecisionSql(communityId)).append(sql`
        AND review.automod_flagged_at >= NOW() - (${windowHours}::text || ' hours')::interval`)
}

export function agentModerationAutomodBranch(communityId: string, windowHours: number) {
  return agentModerationSelect().append(agentModerationFrom(communityId, windowHours))
}

function agentModerationSelect() {
  return sql`
      SELECT
        'agent_moderation:' || am.id::text AS source_key,
        'agent_moderation'::moderation_training_source_types AS source_type,
        post.id AS post_id,
        post.community_id AS community_id,
        am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256,
        mod.slug AS moderator_slug,
        COALESCE(NULLIF(BTRIM(post.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(post.title), '') AS authored_title,
        post.declared_language,
        post.lingua_rs_detected_language,
        LEFT(post.markdown, 500) AS markdown_preview,
        post.post_type,
        CASE WHEN post.post_type = 'comment' AND root_post.id IS NOT NULL THEN '/' || CASE root_post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' WHEN 'topic_recommendation' THEN 'topic-recommendations' ELSE root_post.post_type::text END || '/' || root_post.id::text || '/comment/' || post.id::text WHEN post.post_type = 'topic_recommendation' THEN '/topic-recommendations/' || post.id::text || '/edit' ELSE '/' || CASE post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' ELSE post.post_type::text END || '/' || post.id::text END AS post_href,
        post.created_at,
        COALESCE(post.in_review_at, post.rejected_at, am.created_at) AS action_at,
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
        NULL::community_automod_actions AS automod_action,
        CASE WHEN post.rejected_at IS NOT NULL THEN 'rejected' ELSE 'in_review' END::text AS current_state,
        latest_feedback.label AS feedback_label,
        NULL::text AS rule_text`
}

function agentModerationFrom(communityId: string, windowHours: number) {
  return sql`
      FROM agent_moderations am
      JOIN moderator_agents mod ON mod.agent_id = am.agent_id
      JOIN posts post ON post.id = am.post_id
      LEFT JOIN posts root_post ON root_post.id = post.root_post_id AND post.post_type = 'comment'
      LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      LEFT JOIN LATERAL (
        SELECT label
        FROM moderation_training_feedbacks mtf
        WHERE mtf.agent_moderation_id = am.id
          AND mtf.source_type = 'agent_moderation'
          AND mtf.event_type = 'automod_reviewed'
        ORDER BY mtf.id DESC
        LIMIT 1
      ) latest_feedback ON true
      WHERE post.deleted_at IS NULL
        AND `
    .append(currentAgentFlagSql())
    .append(sql`
        AND `)
    .append(platformAgentSignalSql(communityId)).append(sql`
        AND (
          post.in_review_at >= NOW() - (${windowHours}::text || ' hours')::interval
          OR (
            post.in_review_at IS NULL
            AND post.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval
          )
        )`)
}
