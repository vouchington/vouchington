import sql from 'sql-template-strings'
import type { QueryExecutor } from '@data-stores/psql/types'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'

export async function getAutomodFeedbackContext(
  communityId: string,
  sourceType: string,
  id: string,
  expectedInputSha256: Buffer | null,
  { query }: { query: QueryExecutor },
): Promise<{
  post_id: string
  agent_moderation_id: string | null
  input_sha256: Buffer | null
  /** The rule held or approved the post; only a label applies here. */
  is_label_only?: boolean
} | null> {
  if (sourceType === 'agent_moderation' || sourceType === 'community_prompt') {
    const { rows } = await query(sql`/* getAutomodFeedbackContext:agent */
      SELECT am.post_id, am.id AS agent_moderation_id, am.input_sha256,
        (${sourceType} = 'community_prompt' AND cpr.automod_action IN ('hold', 'approve'))
          IS TRUE AS is_label_only
      FROM agent_moderations am
      JOIN posts p ON p.id = am.post_id
      LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      LEFT JOIN community_post_reviews cpr ON cpr.post_id = p.id AND cpr.community_id = ${communityId}
      WHERE am.id = ${id}
        AND p.deleted_at IS NULL
        AND am.is_flagged IS TRUE
        AND am.deleted_at IS NULL
        AND am.input_sha256 IS NOT DISTINCT FROM p.llm_moderation_content_sha256
        AND (
          (
            ${sourceType} = 'community_prompt'
            AND cap.community_id = ${communityId}
            AND (
              (cpr.automod_action = 'unpublish' AND cpr.unpublished_at = cpr.automod_flagged_at)
              OR (cpr.automod_action = 'hold' AND cpr.approved_at IS NULL
                AND cpr.rejected_at IS NULL AND cpr.unpublished_at IS NULL)
              OR (cpr.automod_action = 'approve' AND cpr.approved_at = cpr.automod_flagged_at
                AND cpr.unpublished_at IS NULL)
            )
            AND cpr.automod_flagged_content_sha256 = p.llm_moderation_content_sha256
            AND am.prompt_id = cpr.automod_community_agent_prompt_id
            AND am.input_sha256 = cpr.automod_flagged_content_sha256
          )
          OR (
            ${sourceType} = 'agent_moderation'
            AND cap.id IS NULL
            AND p.community_id = ${communityId}
            AND (p.in_review_at IS NOT NULL OR p.rejected_at IS NOT NULL)
          )
        )
      LIMIT 1
    `)
    return (
      (rows[0] as
        | {
            post_id: string
            agent_moderation_id: string
            input_sha256: Buffer
            is_label_only: boolean
          }
        | undefined) ?? null
    )
  }

  const { rows } = await query(sql`/* getAutomodFeedbackContext:post */
    SELECT
      p.id AS post_id,
      NULL::uuid AS agent_moderation_id,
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
        WHERE version_id = version.id AND source::text = ${sourceType}
        ORDER BY id DESC LIMIT 1
      ) latest
      WHERE latest.disposition IN ('review', 'reject')
    ) disposition ON true
    WHERE p.id = ${id}
      AND p.community_id = ${communityId}
      AND p.deleted_at IS NULL
      AND p.rejected_at IS NOT NULL
      AND ${sourceType} IN ('openai_omni', 'spam_detection')
      AND version.content_sha256 IS NOT DISTINCT FROM ${expectedInputSha256}
    LIMIT 1
  `)
  return (
    (rows[0] as
      | { post_id: string; agent_moderation_id: null; input_sha256: Buffer | null }
      | undefined) ?? null
  )
}

export async function hasExistingAutomodFeedback({
  query,
  ...input
}: {
  sourceType: string
  postId: string
  agentModerationId: string | null
  inputSha256: Buffer | null
  query: QueryExecutor
}): Promise<boolean> {
  const { rows } = await query(sql`/* hasExistingAutomodFeedback */
    SELECT 1
    FROM moderation_training_feedbacks mtf
    WHERE mtf.source_type = ${input.sourceType}
      AND mtf.event_type = 'automod_reviewed'
      AND mtf.post_id = ${input.postId}
      AND (
        (${input.agentModerationId}::uuid IS NOT NULL AND mtf.agent_moderation_id = ${input.agentModerationId})
        OR (
          ${input.agentModerationId}::uuid IS NULL
          AND mtf.input_sha256 IS NOT DISTINCT FROM ${input.inputSha256}
        )
      )
    LIMIT 1
  `)
  return rows.length > 0
}

export async function lockAutomodFeedbackPostRow(
  postId: string,
  query: QueryExecutor,
): Promise<boolean> {
  const result = await query(sql`/* lockAutomodFeedbackPostRow */
    SELECT 1
    FROM posts
    WHERE id = ${postId}
      AND deleted_at IS NULL

  `)
  return (result.rowCount ?? 0) > 0
}
