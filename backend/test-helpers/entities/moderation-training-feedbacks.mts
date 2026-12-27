import { read } from '@data-stores/psql'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import sql from 'sql-template-strings'

export async function getTestPostClearanceState(postId: string): Promise<
  | {
      approved_at: Date | null
      rejected_at: Date | null
      is_flagged_by_openai_omni_moderation: boolean | null
      spam_detection_flagged: boolean | null
    }
  | undefined
> {
  const { rows } = await read<{
    approved_at: Date | null
    rejected_at: Date | null
    is_flagged_by_openai_omni_moderation: boolean | null
    spam_detection_flagged: boolean | null
  }>(
    sql`/* getTestPostClearanceState */
      SELECT
        approved_at,
        rejected_at,
        CASE WHEN openai.disposition IS NULL THEN NULL ELSE openai.disposition <> 'pass' END AS is_flagged_by_openai_omni_moderation,
        CASE WHEN spam.disposition IS NULL THEN NULL ELSE spam.disposition <> 'pass' END AS spam_detection_flagged
      FROM posts post
      LEFT JOIN post_moderation_versions version
        ON version.post_id = post.id
       AND version.content_sha256 = post.llm_moderation_content_sha256
       AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      LEFT JOIN LATERAL (
        SELECT disposition
        FROM post_moderation_dispositions
        WHERE version_id = version.id AND source = 'openai_omni'
        ORDER BY id DESC LIMIT 1
      ) openai ON true
      LEFT JOIN LATERAL (
        SELECT disposition
        FROM post_moderation_dispositions
        WHERE version_id = version.id AND source = 'spam_detection'
        ORDER BY id DESC LIMIT 1
      ) spam ON true
      WHERE post.id = ${postId}
      ORDER BY version.id DESC NULLS LAST LIMIT 1
      `,
  )
  return rows[0]
}

export async function getLatestTestModerationTrainingFeedback(input: {
  postId: string
  sourceType: string
  humanAction: string
}): Promise<
  | {
      label: string
      community_id: string | null
      metadata: Record<string, unknown>
    }
  | undefined
> {
  const { rows } = await read<{
    label: string
    community_id: string | null
    metadata: Record<string, unknown>
  }>(
    sql`/* getLatestTestModerationTrainingFeedback */
    SELECT label, community_id, metadata
    FROM moderation_training_feedbacks
    WHERE post_id = ${input.postId}
      AND source_type = ${input.sourceType}
      AND human_action = ${input.humanAction}
    ORDER BY id DESC
    LIMIT 1
  `,
  )
  return rows[0]
}

/** The latest label a moderator saved from a rule test run, which belongs to a community, not a post. */
export async function getLatestTestPromptTestTrainingFeedback(communityId: string): Promise<
  | {
      label: string
      metadata: Record<string, unknown>
    }
  | undefined
> {
  const { rows } = await read<{ label: string; metadata: Record<string, unknown> }>(
    sql`/* getLatestTestPromptTestTrainingFeedback */
    SELECT label, metadata
    FROM moderation_training_feedbacks
    WHERE community_id = ${communityId}
      AND source_type = 'prompt_test_run'
      AND human_action = 'save_prompt_test_run'
    ORDER BY id DESC
    LIMIT 1
  `,
  )
  return rows[0]
}

export async function getLatestTestAppealTrainingFeedback(
  moderationAppealId: string,
): Promise<{ label: string; post_id: string | null } | undefined> {
  const { rows } = await read<{ label: string; post_id: string | null }>(
    sql`/* getLatestTestAppealTrainingFeedback */
      SELECT label, post_id
      FROM moderation_training_feedbacks
      WHERE moderation_appeal_id = ${moderationAppealId}
        AND source_type = 'moderation_appeal'
      ORDER BY id DESC
      LIMIT 1
    `,
  )
  return rows[0]
}

export async function readTestModerationTrainingFeedbacks(
  postId: string,
): Promise<Array<{ agent_moderation_id: string | null; event_type: string; label: string }>> {
  const { rows } = await read<{
    agent_moderation_id: string | null
    event_type: string
    label: string
  }>(
    sql`/* readTestModerationTrainingFeedbacks */
      SELECT agent_moderation_id, event_type, label
      FROM moderation_training_feedbacks
      WHERE post_id = ${postId}
      ORDER BY id
      LIMIT 100`,
  )
  return rows
}

export async function reportFeedbackForPost(postId: string) {
  const { rows } = await read(sql`/* reportFeedbackForPost */
    SELECT moderation_report_id, event_type, label, human_action, actor_user_id, community_id, metadata
    FROM moderation_training_feedbacks
    WHERE post_id = ${postId} AND source_type = 'moderation_report'
    ORDER BY moderation_report_id`)
  return rows
}
