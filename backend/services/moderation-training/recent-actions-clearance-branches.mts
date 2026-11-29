import sql from 'sql-template-strings'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'

// Include source_type in the distinct key so a source filter can skip this branch.
export function clearanceRejectionAutomodBranch(communityId: string, windowHours: number) {
  return clearanceRejectionSelect().append(clearanceRejectionFrom(communityId, windowHours))
}

function clearanceRejectionSelect() {
  return sql`
      SELECT DISTINCT ON (p.id, source_type)
        'openai_omni:' || p.id::text || ':' || encode(version.content_sha256, 'hex') AS source_key,
        'openai_omni'::moderation_training_source_types AS source_type,
        p.id AS post_id,
        p.community_id AS community_id,
        NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256,
        NULL::text AS moderator_slug,
        COALESCE(NULLIF(BTRIM(p.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(p.title), '') AS authored_title,
        p.declared_language,
        p.lingua_rs_detected_language,
        LEFT(p.markdown, 500) AS markdown_preview,
        p.post_type,
        CASE WHEN p.post_type = 'comment' AND root_post.id IS NOT NULL THEN '/' || CASE root_post.post_type WHEN 'data_point' THEN 'data-point' WHEN 'blog_post' THEN 'blog-post' WHEN 'topic_recommendation' THEN 'topic-recommendations' ELSE root_post.post_type::text END || '/' || root_post.id::text || '/comment/' || p.id::text WHEN p.post_type = 'topic_recommendation' THEN '/topic-recommendations/' || p.id::text || '/edit' ELSE '/' || CASE p.post_type WHEN 'data_point' THEN 'data-point' WHEN 'blog_post' THEN 'blog-post' ELSE p.post_type::text END || '/' || p.id::text END AS post_href,
        p.created_at,
        p.rejected_at AS action_at,
        NULL::double precision AS confidence_score,
        TRUE AS is_flagged,
        '[]'::jsonb AS categories,
        disposition.evidence AS model_output,
        'rejected'::text AS current_state,
        latest_feedback.label AS feedback_label`
}

function clearanceRejectionFrom(communityId: string, windowHours: number) {
  return sql`
      FROM posts p
      JOIN post_moderation_versions version
        ON version.post_id = p.id
       AND version.content_sha256 = p.llm_moderation_content_sha256
       AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      JOIN LATERAL (
        SELECT evidence
        FROM (
          SELECT disposition, evidence
          FROM post_moderation_dispositions
          WHERE version_id = version.id AND source = 'openai_omni'
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition IN ('review', 'reject')
      ) disposition ON true
      LEFT JOIN LATERAL (
        SELECT root.id, root.post_type
        FROM posts root
        WHERE root.id = p.root_post_id AND p.post_type = 'comment'
        LIMIT 1
      ) root_post ON true
      LEFT JOIN moderation_training_feedbacks latest_feedback
        ON latest_feedback.source_type = 'openai_omni'
       AND latest_feedback.event_type = 'automod_reviewed'
       AND latest_feedback.post_id = p.id
       AND latest_feedback.input_sha256 = version.content_sha256
      WHERE p.community_id = ${communityId}
        AND p.deleted_at IS NULL
        AND p.rejected_at IS NOT NULL
        AND p.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval
      ORDER BY p.id, source_type, latest_feedback.id DESC`
}

export function spamDetectionAutomodBranch(communityId: string, windowHours: number) {
  return spamDetectionSelect().append(spamDetectionFrom(communityId, windowHours))
}

function spamDetectionSelect() {
  return sql`
      SELECT DISTINCT ON (p.id, source_type)
        'spam_detection:' || p.id::text || ':' || encode(version.content_sha256, 'hex') AS source_key,
        'spam_detection'::moderation_training_source_types AS source_type,
        p.id AS post_id,
        p.community_id AS community_id,
        NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256,
        NULL::text AS moderator_slug,
        COALESCE(NULLIF(BTRIM(p.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(p.title), '') AS authored_title,
        p.declared_language,
        p.lingua_rs_detected_language,
        LEFT(p.markdown, 500) AS markdown_preview,
        p.post_type,
        CASE WHEN p.post_type = 'comment' AND root_post.id IS NOT NULL THEN '/' || CASE root_post.post_type WHEN 'data_point' THEN 'data-point' WHEN 'blog_post' THEN 'blog-post' WHEN 'topic_recommendation' THEN 'topic-recommendations' ELSE root_post.post_type::text END || '/' || root_post.id::text || '/comment/' || p.id::text WHEN p.post_type = 'topic_recommendation' THEN '/topic-recommendations/' || p.id::text || '/edit' ELSE '/' || CASE p.post_type WHEN 'data_point' THEN 'data-point' WHEN 'blog_post' THEN 'blog-post' ELSE p.post_type::text END || '/' || p.id::text END AS post_href,
        p.created_at,
        p.rejected_at AS action_at,
        NULLIF(disposition.evidence->>'composite_score', '')::double precision AS confidence_score,
        TRUE AS is_flagged,
        '[]'::jsonb AS categories,
        disposition.evidence AS model_output,
        'rejected'::text AS current_state,
        latest_feedback.label AS feedback_label`
}

function spamDetectionFrom(communityId: string, windowHours: number) {
  return sql`
      FROM posts p
      JOIN post_moderation_versions version
        ON version.post_id = p.id
       AND version.content_sha256 = p.llm_moderation_content_sha256
       AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      JOIN LATERAL (
        SELECT evidence
        FROM (
          SELECT disposition, evidence
          FROM post_moderation_dispositions
          WHERE version_id = version.id AND source = 'spam_detection'
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition IN ('review', 'reject')
      ) disposition ON true
      LEFT JOIN LATERAL (
        SELECT root.id, root.post_type
        FROM posts root
        WHERE root.id = p.root_post_id AND p.post_type = 'comment'
        LIMIT 1
      ) root_post ON true
      LEFT JOIN moderation_training_feedbacks latest_feedback
        ON latest_feedback.source_type = 'spam_detection'
       AND latest_feedback.event_type = 'automod_reviewed'
       AND latest_feedback.post_id = p.id
       AND latest_feedback.input_sha256 = version.content_sha256
      WHERE p.community_id = ${communityId}
        AND p.deleted_at IS NULL
        AND p.rejected_at IS NOT NULL
        AND p.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval
      ORDER BY p.id, source_type, latest_feedback.id DESC`
}
