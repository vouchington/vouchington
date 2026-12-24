import sql from 'sql-template-strings'
import {
  actionableDispositionSql,
  classifierRejectedPostSql,
  currentModerationVersionSql,
} from './automod-signal-conditions.mts'

type ClearanceSource = 'openai_omni' | 'spam_detection'
export type ClearanceFeedbackMode = 'unreviewed' | 'latest'

function matchesClearanceAction(sourceType: ClearanceSource) {
  // Both lookup keys come from the current version, whose content digest is non-null.
  return sql`feedback.post_id = version.post_id
    AND feedback.source_type = ${sourceType}
    AND feedback.event_type = 'automod_reviewed'
    AND feedback.input_sha256 = version.content_sha256`
}

function clearanceFeedbackLabel(mode: ClearanceFeedbackMode) {
  return mode === 'unreviewed' ? sql`NULL::moderation_training_labels` : sql`feedback.label`
}

function latestClearanceFeedbackJoin(sourceType: ClearanceSource, mode: ClearanceFeedbackMode) {
  if (mode === 'unreviewed') return sql``

  // ID order chooses one label even when several reviewed events match this action.
  return sql`LEFT JOIN moderation_training_feedbacks feedback ON `.append(
    matchesClearanceAction(sourceType),
  ).append(sql` AND NOT EXISTS (
      SELECT 1 FROM moderation_training_feedbacks newer
      WHERE newer.post_id = feedback.post_id
        AND newer.source_type = feedback.source_type
        AND newer.event_type = 'automod_reviewed'
        AND newer.input_sha256 = feedback.input_sha256
        AND newer.id > feedback.id
    )`)
}

function unreviewedClearanceFilter(sourceType: ClearanceSource, mode: ClearanceFeedbackMode) {
  if (mode === 'latest') return sql``
  return sql` AND NOT EXISTS (SELECT 1 FROM moderation_training_feedbacks feedback WHERE `
    .append(matchesClearanceAction(sourceType))
    .append(sql`)`)
}

export function clearanceRejectionAutomodBranch(
  communityId: string,
  windowHours: number,
  mode: ClearanceFeedbackMode,
) {
  return clearanceRejectionSelect(mode)
    .append(clearanceRejectionFrom(communityId, windowHours, mode))
    .append(unreviewedClearanceFilter('openai_omni', mode))
}

function clearanceRejectionSelect(mode: ClearanceFeedbackMode) {
  return sql`
      SELECT
        'openai_omni:' || post.id::text || ':' || encode(version.content_sha256, 'hex') AS source_key,
        'openai_omni'::moderation_training_source_types AS source_type,
        post.id AS post_id,
        post.community_id AS community_id,
        NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256,
        NULL::text AS moderator_slug,
        COALESCE(NULLIF(BTRIM(post.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(post.title), '') AS authored_title,
        post.declared_language,
        post.lingua_rs_detected_language,
        LEFT(post.markdown, 500) AS markdown_preview,
        post.post_type,
        CASE WHEN post.post_type = 'comment' AND root_post.id IS NOT NULL THEN '/' || CASE root_post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' WHEN 'topic_recommendation' THEN 'topic-recommendations' ELSE root_post.post_type::text END || '/' || root_post.id::text || '/comment/' || post.id::text WHEN post.post_type = 'topic_recommendation' THEN '/topic-recommendations/' || post.id::text || '/edit' ELSE '/' || CASE post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' ELSE post.post_type::text END || '/' || post.id::text END AS post_href,
        post.created_at,
        post.rejected_at AS action_at,
        NULL::double precision AS confidence_score,
        TRUE AS is_flagged,
        '[]'::jsonb AS categories,
        disposition.evidence AS model_output,
        NULL::community_automod_actions AS automod_action,
        'rejected'::text AS current_state,
        `
    .append(clearanceFeedbackLabel(mode))
    .append(sql` AS feedback_label, NULL::text AS rule_text`)
}

function clearanceRejectionFrom(
  communityId: string,
  windowHours: number,
  mode: ClearanceFeedbackMode,
) {
  return sql`
      FROM posts post
      JOIN post_moderation_versions version
        ON version.post_id = post.id
       AND `
    .append(currentModerationVersionSql())
    .append(sql`
      JOIN LATERAL (
        SELECT evidence
        FROM (
          SELECT disposition, evidence
          FROM post_moderation_dispositions
          WHERE version_id = version.id AND source = 'openai_omni'
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition `)
    .append(actionableDispositionSql())
    .append(sql`
      ) disposition ON true
      `)
    .append(latestClearanceFeedbackJoin('openai_omni', mode))
    .append(sql`
      LEFT JOIN posts root_post ON root_post.id = post.root_post_id AND post.post_type = 'comment'
      WHERE post.deleted_at IS NULL
        AND `)
    .append(classifierRejectedPostSql(communityId)).append(sql`
        AND post.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval`)
}

export function spamDetectionAutomodBranch(
  communityId: string,
  windowHours: number,
  mode: ClearanceFeedbackMode,
) {
  return spamDetectionSelect(mode)
    .append(spamDetectionFrom(communityId, windowHours, mode))
    .append(unreviewedClearanceFilter('spam_detection', mode))
}

function spamDetectionSelect(mode: ClearanceFeedbackMode) {
  return sql`
      SELECT
        'spam_detection:' || post.id::text || ':' || encode(version.content_sha256, 'hex') AS source_key,
        'spam_detection'::moderation_training_source_types AS source_type,
        post.id AS post_id,
        post.community_id AS community_id,
        NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256,
        NULL::text AS moderator_slug,
        COALESCE(NULLIF(BTRIM(post.title), ''), 'Untitled post') AS title,
        NULLIF(BTRIM(post.title), '') AS authored_title,
        post.declared_language,
        post.lingua_rs_detected_language,
        LEFT(post.markdown, 500) AS markdown_preview,
        post.post_type,
        CASE WHEN post.post_type = 'comment' AND root_post.id IS NOT NULL THEN '/' || CASE root_post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' WHEN 'topic_recommendation' THEN 'topic-recommendations' ELSE root_post.post_type::text END || '/' || root_post.id::text || '/comment/' || post.id::text WHEN post.post_type = 'topic_recommendation' THEN '/topic-recommendations/' || post.id::text || '/edit' ELSE '/' || CASE post.post_type WHEN 'experience' THEN 'experience' WHEN 'blog_post' THEN 'blog-post' ELSE post.post_type::text END || '/' || post.id::text END AS post_href,
        post.created_at,
        post.rejected_at AS action_at,
        NULLIF(disposition.evidence->>'composite_score', '')::double precision AS confidence_score,
        TRUE AS is_flagged,
        '[]'::jsonb AS categories,
        disposition.evidence AS model_output,
        NULL::community_automod_actions AS automod_action,
        'rejected'::text AS current_state,
        `
    .append(clearanceFeedbackLabel(mode))
    .append(sql` AS feedback_label, NULL::text AS rule_text`)
}

function spamDetectionFrom(communityId: string, windowHours: number, mode: ClearanceFeedbackMode) {
  return sql`
      FROM posts post
      JOIN post_moderation_versions version
        ON version.post_id = post.id
       AND `
    .append(currentModerationVersionSql())
    .append(sql`
      JOIN LATERAL (
        SELECT evidence
        FROM (
          SELECT disposition, evidence
          FROM post_moderation_dispositions
          WHERE version_id = version.id AND source = 'spam_detection'
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition `)
    .append(actionableDispositionSql())
    .append(sql`
      ) disposition ON true
      `)
    .append(latestClearanceFeedbackJoin('spam_detection', mode))
    .append(sql`
      LEFT JOIN posts root_post ON root_post.id = post.root_post_id AND post.post_type = 'comment'
      WHERE post.deleted_at IS NULL
        AND `)
    .append(classifierRejectedPostSql(communityId)).append(sql`
        AND post.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval`)
}
