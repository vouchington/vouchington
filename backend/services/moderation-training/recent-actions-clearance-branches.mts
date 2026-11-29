import sql from 'sql-template-strings'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'

type ClearanceAutomodSource = 'openai_omni' | 'spam_detection'

function clearanceSourceLiteral(source: ClearanceAutomodSource) {
  return source === 'openai_omni' ? sql`'openai_omni'` : sql`'spam_detection'`
}

export function clearanceRejectionAutomodBranch(
  communityId: string,
  windowHours: number,
  options: { unreviewedOnly?: boolean } = {},
) {
  return clearanceAutomodBranch('openai_omni', communityId, windowHours, options)
}

export function spamDetectionAutomodBranch(
  communityId: string,
  windowHours: number,
  options: { unreviewedOnly?: boolean } = {},
) {
  return clearanceAutomodBranch('spam_detection', communityId, windowHours, options)
}

function clearanceAutomodBranch(
  source: ClearanceAutomodSource,
  communityId: string,
  windowHours: number,
  options: { unreviewedOnly?: boolean } = {},
) {
  const unreviewedOnly = options.unreviewedOnly ?? false
  return clearanceSelect(source, unreviewedOnly).append(
    clearanceFrom(source, communityId, windowHours, unreviewedOnly),
  )
}

function clearanceSelect(source: ClearanceAutomodSource, unreviewedOnly: boolean) {
  const query = sql`
      SELECT
        `
    .append(source === 'openai_omni' ? sql`'openai_omni:'` : sql`'spam_detection:'`)
    .append(sql` || p.id::text || ':' || encode(version.content_sha256, 'hex') AS source_key,
        `)
    .append(clearanceSourceLiteral(source))
    .append(sql`::moderation_training_source_types AS source_type,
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
        p.root_post_id,
        p.created_at,
        p.rejected_at AS action_at,`)
    .append(
      source === 'openai_omni'
        ? sql`
        NULL::double precision AS confidence_score,`
        : sql`
        NULLIF(disposition.evidence->>'composite_score', '')::double precision AS confidence_score,`,
    )
    .append(sql`
        TRUE AS is_flagged,
        '[]'::jsonb AS categories,
        disposition.evidence AS model_output,
        'rejected'::text AS current_state,`)
    .append(
      unreviewedOnly
        ? sql`
        NULL::moderation_training_labels AS feedback_label`
        : sql`
        latest_feedback.label AS feedback_label`,
    )
  return query
}

function clearanceFrom(
  source: ClearanceAutomodSource,
  communityId: string,
  windowHours: number,
  unreviewedOnly: boolean,
) {
  const query = sql`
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
          WHERE version_id = version.id AND source = `.append(clearanceSourceLiteral(source))
    .append(sql`
          ORDER BY id DESC LIMIT 1
        ) latest
        WHERE latest.disposition IN ('review', 'reject')
      ) disposition ON true`)
  if (!unreviewedOnly) {
    query
      .append(sql`
      LEFT JOIN moderation_training_feedbacks latest_feedback
        ON latest_feedback.source_type = `)
      .append(clearanceSourceLiteral(source))
      .append(sql`
       AND latest_feedback.event_type = 'automod_reviewed'
       AND latest_feedback.post_id = p.id
       AND latest_feedback.input_sha256 = version.content_sha256
       AND NOT EXISTS (
         SELECT 1
         FROM moderation_training_feedbacks newer_mtf
         WHERE newer_mtf.source_type = `)
      .append(clearanceSourceLiteral(source)).append(sql`
           AND newer_mtf.event_type = 'automod_reviewed'
           AND newer_mtf.post_id = latest_feedback.post_id
           AND newer_mtf.input_sha256 = latest_feedback.input_sha256
           AND newer_mtf.id > latest_feedback.id
       )`)
  }
  query.append(sql`
      WHERE p.community_id = ${communityId}
        AND p.deleted_at IS NULL
        AND p.rejected_at IS NOT NULL
        AND p.rejected_at >= NOW() - (${windowHours}::text || ' hours')::interval`)
  if (unreviewedOnly) {
    query
      .append(sql`
        AND NOT EXISTS (
          SELECT 1
          FROM moderation_training_feedbacks mtf
          WHERE mtf.source_type = `)
      .append(clearanceSourceLiteral(source)).append(sql`
            AND mtf.event_type = 'automod_reviewed'
            AND mtf.post_id = p.id
            AND mtf.input_sha256 = version.content_sha256
        )`)
  }
  return query
}
