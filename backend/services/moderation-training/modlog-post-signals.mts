import sql, { type SQLStatement } from 'sql-template-strings'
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

/**
 * The unreversed automod signals on one `post` of the history read, as a JSON scalar subquery. It
 * reads the enclosing `post` and its community `review`. The per-source limit only bounds the read:
 * the feedback endpoint decides what a reinstatement applies.
 */
export function modlogPostSignalsSql(communityId: string): SQLStatement {
  return sql`
    (SELECT jsonb_build_object(
        'is_kept', COALESCE(BOOL_OR(signal.is_reviewed), FALSE),
        'has_community', COALESCE(BOOL_OR(signal.source_type = 'community_prompt'), FALSE),
        'has_platform', COALESCE(BOOL_OR(signal.source_type <> 'community_prompt'), FALSE),
        'has_platform_classifier',
          COALESCE(BOOL_OR(signal.source_type = 'platform_classifier'), FALSE),
        'source_key', (ARRAY_AGG(signal.source_key ORDER BY signal.source_key)
          FILTER (WHERE NOT signal.is_reviewed))[1]
      )
      FROM (
        (SELECT 'community_prompt' AS source_type,
          'community_prompt:' || am.id::text AS source_key,
          EXISTS (
            SELECT 1 FROM moderation_training_feedbacks mtf
            WHERE mtf.source_type = 'community_prompt' AND mtf.event_type = 'automod_reviewed'
              AND mtf.post_id = post.id AND mtf.agent_moderation_id = am.id
          ) AS is_reviewed,
          `
    .append(agentFlagClearedSql('community_prompt'))
    .append(sql` AS is_cleared
        FROM agent_moderations am
        JOIN community_agent_prompts cap ON cap.id = am.prompt_id
        WHERE am.post_id = post.id
          AND `)
    .append(currentAgentFlagSql())
    .append(sql` AND `)
    .append(ruleDecisionSql(communityId))
    .append(sql` AND `)
    .append(ruleRemovalStandsSql())
    .append(sql`
        ORDER BY am.id DESC
        LIMIT 100)

        UNION ALL

        (SELECT 'platform_classifier', NULL, FALSE, `)
    .append(classifierFlagClearedSql())
    .append(sql`
        FROM post_moderation_versions version
        CROSS JOIN UNNEST(
          ARRAY['openai_omni', 'spam_detection']::post_moderation_sources[]
        ) AS classifier(source)
        WHERE version.post_id = post.id
          AND `)
    .append(currentModerationVersionSql())
    .append(sql` AND `)
    .append(classifierSignalSql(communityId))
    .append(sql`
        ORDER BY version.id DESC
        LIMIT 100)

        UNION ALL

        (SELECT 'agent_moderation',
          'agent_moderation:' || am.id::text,
          EXISTS (
            SELECT 1 FROM moderation_training_feedbacks mtf
            WHERE mtf.source_type = 'agent_moderation' AND mtf.event_type = 'automod_reviewed'
              AND mtf.post_id = post.id AND mtf.agent_moderation_id = am.id
          ),
          `)
    .append(agentFlagClearedSql('agent_moderation'))
    .append(sql`
        FROM agent_moderations am
        LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
        WHERE am.post_id = post.id
          AND `)
    .append(currentAgentFlagSql())
    .append(sql` AND `)
    .append(platformAgentSignalSql(communityId)).append(sql`
        ORDER BY am.id DESC
        LIMIT 100)
      ) signal
      WHERE NOT signal.is_cleared
    )
  `)
}
