import sql from 'sql-template-strings'
import type { QueryExecutor } from '@data-stores/psql/types'
import {
  agentFlagClearedSql,
  classifierFlagClearedSql,
  classifierSignalSql,
  currentAgentFlagSql,
  currentModerationVersionSql,
  platformAgentSignalSql,
  ruleDecisionSql,
  ruleRemovalStandsSql,
} from './automod-signal-conditions.mts'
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
  const statement = sql`/* hasOtherActiveAutomodSignals */
    WITH active_signal AS (
      SELECT classifier.source::text::moderation_training_source_types AS source_type,
        post.id AS post_id, NULL::uuid AS agent_moderation_id,
        version.content_sha256 AS input_sha256
      FROM posts post
      CROSS JOIN UNNEST(
        ARRAY['openai_omni', 'spam_detection']::post_moderation_sources[]
      ) AS classifier(source)
      JOIN post_moderation_versions version ON version.post_id = post.id AND `
    .append(currentModerationVersionSql())
    .append(sql`
      WHERE post.id = ${input.postId}
        AND post.deleted_at IS NULL
        AND `)
    .append(classifierSignalSql(input.communityId))
    .append(sql` AND NOT `)
    .append(classifierFlagClearedSql())
    .append(sql`
      UNION ALL
      SELECT 'agent_moderation'::moderation_training_source_types AS source_type,
        post.id AS post_id, am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256
      FROM agent_moderations am
      JOIN posts post ON post.id = am.post_id
      LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      WHERE post.id = ${input.postId}
        AND post.deleted_at IS NULL
        AND `)
    .append(currentAgentFlagSql())
    .append(sql` AND `)
    .append(platformAgentSignalSql(input.communityId))
    .append(sql` AND NOT `)
    .append(agentFlagClearedSql('agent_moderation'))
    .append(sql`
      UNION ALL
      SELECT 'community_prompt'::moderation_training_source_types AS source_type,
        post.id AS post_id, am.id AS agent_moderation_id,
        NULL::bytea AS input_sha256
      FROM agent_moderations am
      JOIN posts post ON post.id = am.post_id
      JOIN community_agent_prompts cap ON cap.id = am.prompt_id
      JOIN community_post_reviews review
        ON review.post_id = post.id AND review.community_id = cap.community_id
      WHERE post.id = ${input.postId}
        AND post.deleted_at IS NULL
        AND `)
    .append(currentAgentFlagSql())
    .append(sql` AND `)
    .append(ruleDecisionSql(input.communityId))
    .append(sql` AND `)
    .append(ruleRemovalStandsSql())
    .append(sql` AND NOT `)
    .append(agentFlagClearedSql('community_prompt')).append(sql`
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
  const { rows } = await query(statement)
  return rows.length > 0
}
