import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import sql, { type SQLStatement } from 'sql-template-strings'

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
          EXISTS (
            SELECT 1 FROM moderation_training_feedbacks mtf
            WHERE mtf.source_type = 'community_prompt' AND mtf.event_type = 'automod_reviewed'
              AND mtf.label = 'false_positive' AND mtf.agent_moderation_id = am.id
          ) AS is_cleared
        FROM agent_moderations am
        JOIN community_agent_prompts cap ON cap.id = am.prompt_id
        WHERE am.post_id = post.id
          AND cap.community_id = ${communityId}
          AND am.is_flagged IS TRUE
          AND am.deleted_at IS NULL
          AND review.automod_action = 'unpublish'
          AND review.unpublished_at = review.automod_flagged_at
          AND am.prompt_id = review.automod_community_agent_prompt_id
          AND am.input_sha256 = review.automod_flagged_content_sha256
          AND review.automod_flagged_content_sha256 = post.llm_moderation_content_sha256
        ORDER BY am.id DESC
        LIMIT 100)

        UNION ALL

        (SELECT 'platform_classifier', NULL, FALSE,
          EXISTS (
            SELECT 1 FROM moderation_training_feedbacks mtf
            WHERE mtf.source_type = classifier.source::text::moderation_training_source_types
              AND mtf.event_type = 'automod_reviewed' AND mtf.post_id = post.id
              AND mtf.label = 'false_positive'
              AND mtf.input_sha256 IS NOT DISTINCT FROM version.content_sha256
          )
        FROM post_moderation_versions version
        CROSS JOIN UNNEST(
          ARRAY['openai_omni', 'spam_detection']::post_moderation_sources[]
        ) AS classifier(source)
        WHERE version.post_id = post.id
          AND version.content_sha256 = post.llm_moderation_content_sha256
          AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
          AND post.community_id = ${communityId}
          AND post.rejected_at IS NOT NULL
          AND (
            SELECT disposition FROM post_moderation_dispositions
            WHERE version_id = version.id AND source = classifier.source
            ORDER BY id DESC LIMIT 1
          ) IN ('review', 'reject')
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
          EXISTS (
            SELECT 1 FROM moderation_training_feedbacks mtf
            WHERE mtf.source_type = 'agent_moderation' AND mtf.event_type = 'automod_reviewed'
              AND mtf.label = 'false_positive' AND mtf.agent_moderation_id = am.id
          )
        FROM agent_moderations am
        LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
        WHERE am.post_id = post.id
          AND cap.id IS NULL
          AND am.is_flagged IS TRUE
          AND am.deleted_at IS NULL
          AND am.input_sha256 IS NOT DISTINCT FROM post.llm_moderation_content_sha256
          AND post.community_id = ${communityId}
          AND (post.in_review_at IS NOT NULL OR post.rejected_at IS NOT NULL)
        ORDER BY am.id DESC
        LIMIT 100)
      ) signal
      WHERE NOT signal.is_cleared
    )
  `
}
