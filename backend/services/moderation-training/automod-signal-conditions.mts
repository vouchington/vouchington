import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import sql, { type SQLStatement } from 'sql-template-strings'

/*
 * What makes an automod signal one a moderator can act on, per source. Shared by the feedback write
 * (`getAutomodFeedbackContext`, `hasOtherActiveAutomodSignals`), the Automod review listing
 * (`searchRecentAutomodActions`) and the read that decides whether moderation history offers a
 * reinstatement (`modlogPostSignalsSql`), so they cannot disagree.
 * Fragments read the post under the alias `post`, its community review under `review`, the agent
 * moderation under `am`, its community prompt (when it has one) under `cap`, and a moderation
 * version under `version`.
 */

/** A rule's hold or approval that no person has changed since. Only a label applies to it. */
export function ruleLabelOnlyStandsSql(): SQLStatement {
  return sql`
    (
      (review.automod_action = 'hold' AND review.approved_at IS NULL
        AND review.rejected_at IS NULL AND review.unpublished_at IS NULL)
      OR (review.automod_action = 'approve' AND review.approved_at = review.automod_flagged_at
        AND review.unpublished_at IS NULL)
    )
  `
}

/** A standing flag from an agent on the post's current content. */
export function currentAgentFlagSql(): SQLStatement {
  return sql`
    am.is_flagged IS TRUE
    AND am.deleted_at IS NULL
    AND am.input_sha256 IS NOT DISTINCT FROM post.llm_moderation_content_sha256
  `
}

/** The community rule's flag is the one behind the review's recorded automod action. */
export function ruleDecisionSql(communityId: string): SQLStatement {
  return sql`
    cap.community_id = ${communityId}
    AND review.automod_flagged_content_sha256 = post.llm_moderation_content_sha256
    AND am.prompt_id = review.automod_community_agent_prompt_id
    AND am.input_sha256 = review.automod_flagged_content_sha256
  `
}

/** The removal the rule made still stands: a later removal by a person writes a new timestamp. */
export function ruleRemovalStandsSql(): SQLStatement {
  return sql`
    review.automod_action = 'unpublish' AND review.unpublished_at = review.automod_flagged_at
  `
}

/** A platform agent's flag, which counts only while the platform holds or rejects the post. */
export function platformAgentSignalSql(communityId: string): SQLStatement {
  return sql`
    cap.id IS NULL
    AND post.community_id = ${communityId}
    AND (post.in_review_at IS NOT NULL OR post.rejected_at IS NOT NULL)
  `
}

/** The post's current content, moderated under the current policy. */
export function currentModerationVersionSql(): SQLStatement {
  return sql`
    version.content_sha256 = post.llm_moderation_content_sha256
    AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
  `
}

/** A platform classifier counts only while the platform rejects the community's post. */
export function classifierRejectedPostSql(communityId: string): SQLStatement {
  return sql`
    post.community_id = ${communityId}
    AND post.rejected_at IS NOT NULL
  `
}

/** Follows a disposition: the values that ask a person to act. */
export function actionableDispositionSql(): SQLStatement {
  return sql`IN ('review', 'reject')`
}

/**
 * A platform classifier counts while the post is rejected and the classifier's latest disposition
 * of the current version asks for review or rejection. Reads the classifier under `classifier`.
 */
export function classifierSignalSql(communityId: string): SQLStatement {
  return classifierRejectedPostSql(communityId)
    .append(sql`
    AND (
      SELECT disposition FROM post_moderation_dispositions
      WHERE version_id = version.id AND source = classifier.source
      ORDER BY id DESC LIMIT 1
    ) `)
    .append(actionableDispositionSql())
}

/** A moderator already reversed this agent flag. */
export function agentFlagClearedSql(
  sourceType: 'agent_moderation' | 'community_prompt',
): SQLStatement {
  return sql`
    EXISTS (
      SELECT 1 FROM moderation_training_feedbacks mtf
      WHERE mtf.source_type = ${sourceType}
        AND mtf.event_type = 'automod_reviewed'
        AND mtf.label = 'false_positive'
        AND mtf.agent_moderation_id = am.id
    )
  `
}

/** A moderator already reversed this `classifier`'s result for the version's content. */
export function classifierFlagClearedSql(): SQLStatement {
  return sql`
    EXISTS (
      SELECT 1 FROM moderation_training_feedbacks mtf
      WHERE mtf.source_type = classifier.source::text::moderation_training_source_types
        AND mtf.event_type = 'automod_reviewed'
        AND mtf.label = 'false_positive'
        AND mtf.post_id = post.id
        AND mtf.input_sha256 IS NOT DISTINCT FROM version.content_sha256
    )
  `
}
