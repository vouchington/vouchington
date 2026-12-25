import sql from 'sql-template-strings'
import type { QueryExecutor } from '@data-stores/psql/types'
import {
  classifierSignalSql,
  currentAgentFlagSql,
  currentModerationVersionSql,
  platformAgentSignalSql,
  ruleDecisionSql,
  ruleLabelOnlyStandsSql,
  ruleRemovalStandsSql,
} from './automod-signal-conditions.mts'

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
  /** The rule approved the post, so a label judges a pass rather than a flag. */
  is_approval?: boolean
} | null> {
  if (sourceType === 'agent_moderation' || sourceType === 'community_prompt') {
    const statement = sql`/* getAutomodFeedbackContext:agent */
      SELECT am.post_id, am.id AS agent_moderation_id, am.input_sha256,
        (${sourceType} = 'community_prompt' AND review.automod_action IN ('hold', 'approve'))
          IS TRUE AS is_label_only,
        (${sourceType} = 'community_prompt' AND review.automod_action = 'approve')
          IS TRUE AS is_approval
      FROM agent_moderations am
      JOIN posts post ON post.id = am.post_id
      LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      LEFT JOIN community_post_reviews review
        ON review.post_id = post.id AND review.community_id = ${communityId}
      WHERE am.id = ${id}
        AND post.deleted_at IS NULL
        AND `
      .append(currentAgentFlagSql())
      .append(sql`
        AND (
          (
            ${sourceType} = 'community_prompt'
            AND (
              (`)
      .append(ruleRemovalStandsSql())
      .append(sql`)
              OR `)
      .append(ruleLabelOnlyStandsSql())
      .append(sql`
            )
            AND `)
      .append(ruleDecisionSql(communityId))
      .append(sql`
          )
          OR (
            ${sourceType} = 'agent_moderation'
            AND `)
      .append(platformAgentSignalSql(communityId)).append(sql`
          )
        )
      LIMIT 1
    `)
    const { rows } = await query(statement)
    return (
      (rows[0] as
        | {
            post_id: string
            agent_moderation_id: string
            input_sha256: Buffer
            is_label_only: boolean
            is_approval: boolean
          }
        | undefined) ?? null
    )
  }

  const statement = sql`/* getAutomodFeedbackContext:post */
    SELECT
      post.id AS post_id,
      NULL::uuid AS agent_moderation_id,
      version.content_sha256 AS input_sha256
    FROM posts post
    CROSS JOIN (SELECT ${sourceType}::post_moderation_sources AS source) classifier
    JOIN post_moderation_versions version ON version.post_id = post.id AND `
    .append(currentModerationVersionSql())
    .append(sql`
    WHERE post.id = ${id}
      AND post.deleted_at IS NULL
      AND `)
    .append(classifierSignalSql(communityId)).append(sql`
      AND ${sourceType} IN ('openai_omni', 'spam_detection')
      AND version.content_sha256 IS NOT DISTINCT FROM ${expectedInputSha256}
    LIMIT 1
  `)
  const { rows } = await query(statement)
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
