import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import { CONFLICT } from '@modules/on-error/error-codes'
import { reviveClassifierRunRequests } from '@services/classifier-run-revival'
import { recordModeratorAction } from '@services/moderator-actions'
import { recordPostPublicationChange } from '@services/post-publication'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import { hasOtherActiveAutomodSignals } from './active-signals.mts'
import { getAutomodFeedbackContext } from './automod-feedback-context.mts'
import { parseAutomodActionSourceKey } from './recent-actions.mts'
import type { RecordAutomodActionFeedbackInput } from './automod-feedback-input.mts'

type AutomodFeedbackContext = NonNullable<Awaited<ReturnType<typeof getAutomodFeedbackContext>>>
type ParsedAutomodSource = NonNullable<ReturnType<typeof parseAutomodActionSourceKey>>
type FeedbackQuery = Parameters<typeof recordPostPublicationChange>[0]

export async function applyAutomodReinstate(
  query: FeedbackQuery,
  input: RecordAutomodActionFeedbackInput,
  context: AutomodFeedbackContext,
  parsed: ParsedAutomodSource,
): Promise<boolean> {
  let appliedAction = true
  const hasOtherActiveSignals = await hasOtherActiveAutomodSignals({
    communityId: input.communityId,
    postId: context.post_id,
    sourceType: parsed.sourceType,
    sourceId: parsed.id,
    inputSha256: parsed.inputSha256,
    query,
  })
  if (hasOtherActiveSignals) {
    appliedAction = false
  } else if (parsed.sourceType === 'community_prompt') {
    // Only the removal this rule made: it shares its timestamp with the automod flag, while any
    // later removal by a person writes a new one.
    const reinstateResult = await query(sql`/* recordAutomodActionFeedback:reinstateCommunityPost */
          UPDATE community_post_reviews
          SET unpublished_at = NULL,
              unpublished_by_id = NULL,
              reviewed_content_sha256 = automod_flagged_content_sha256
          WHERE community_id = ${input.communityId}
            AND post_id = ${context.post_id}
            AND automod_action = 'unpublish'
            AND unpublished_at = automod_flagged_at
            AND automod_community_agent_prompt_id = (
              SELECT prompt_id FROM agent_moderations WHERE id = ${context.agent_moderation_id}
            )
            AND platform_override_at IS NULL
            AND EXISTS (
              SELECT 1 FROM posts post
              WHERE post.id = ${context.post_id} AND post.deleted_at IS NULL
                AND post.llm_moderation_content_sha256 = automod_flagged_content_sha256
                AND NOT EXISTS (
                  SELECT 1
                  FROM (
                    SELECT disposition.disposition, disposition.reason_code
                    FROM post_moderation_versions version
                    JOIN post_moderation_dispositions disposition ON disposition.version_id = version.id
                    WHERE version.post_id = post.id
                      AND version.content_sha256 = post.llm_moderation_content_sha256
                      AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
                      AND disposition.source = 'openai_omni'
                    ORDER BY disposition.id DESC
                    LIMIT 1
                  ) latest
                  WHERE latest.disposition = 'reject' AND latest.reason_code = 'sexual_minors'
                )
            )
        `)
    if ((reinstateResult.rowCount ?? 0) === 0) {
      appliedAction = false
    } else {
      await recordPostPublicationChange(query, {
        scope: { type: 'post', postId: context.post_id },
        reason: 'community_publication_changed',
        impactedCommunityIds: [input.communityId],
        footprint: { priorCommunityId: input.communityId },
      })
    }
  } else {
    // Only platform staff or an appeal reverses a staff decision or a proof-deadline removal, and
    // neither write here lifts a post whose current content was rejected as sexual_minors. A
    // decision committed after target_post read the post changes clearance_version, so the update
    // matches nothing and the whole request is rolled back.
    const reinstateResult = await query<{
      input_sha256: Buffer | null
      reinstated: boolean
    }>(sql`/* recordAutomodActionFeedback:reinstatePostClearance */
          WITH target_post AS (
            SELECT id, clearance_version
            FROM posts post
            WHERE id = ${context.post_id}
              AND (in_review_at IS NOT NULL OR rejected_at IS NOT NULL)
              AND clearance_is_platform_override IS FALSE
              AND clearance_public_reason_code IS DISTINCT FROM 'proof_deadline_expired'
              AND NOT EXISTS (
                SELECT 1
                FROM (
                  SELECT disposition.disposition, disposition.reason_code
                  FROM post_moderation_versions version
                  JOIN post_moderation_dispositions disposition ON disposition.version_id = version.id
                  WHERE version.post_id = post.id
                    AND version.content_sha256 = post.llm_moderation_content_sha256
                    AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
                    AND disposition.source = 'openai_omni'
                  ORDER BY disposition.id DESC
                  LIMIT 1
                ) latest
                WHERE latest.disposition = 'reject' AND latest.reason_code = 'sexual_minors'
              )
          ),
          inserted_change AS (
            INSERT INTO post_clearance_changes (post_id, change_type, changed_by_id, metadata)
            SELECT
              target_post.id,
              'approve',
              ${input.actorUserId},
              ${JSON.stringify({ source_key: input.sourceKey, moderation_training: true })}::jsonb
            FROM target_post
            RETURNING id, post_id, created_at, changed_by_id
          ),
          reinstated_post AS (
          UPDATE posts
          SET clearance_version = posts.clearance_version + 1,
              clearance_changed_at = inserted_change.created_at,
              clearance_changed_by_id = inserted_change.changed_by_id,
              clearance_public_reason_code = NULL,
              clearance_is_platform_override = FALSE,
              approved_at = inserted_change.created_at,
              rejected_at = NULL,
              in_review_at = NULL,
              updated_by_id = ${input.actorUserId}
          FROM inserted_change, target_post
          WHERE posts.id = inserted_change.post_id
            AND posts.id = target_post.id
            AND posts.clearance_version = target_post.clearance_version
          RETURNING posts.id, posts.llm_moderation_content_sha256 AS input_sha256
          )
          SELECT reinstated_post.input_sha256, reinstated_post.id IS NOT NULL AS reinstated
          FROM inserted_change
          LEFT JOIN reinstated_post ON TRUE
        `)
    const reinstated = reinstateResult.rows[0]
    if (!reinstated) {
      appliedAction = false
    } else {
      if (!reinstated.reinstated)
        throw createCodedError(409, 'Automod action state changed', CONFLICT)
      const inputSha256 = reinstated.input_sha256
      if (inputSha256)
        await reviveClassifierRunRequests(query, {
          subject: { postId: context.post_id, rssFeedItemId: null },
          inputSha256,
        })
      await recordPostPublicationChange(query, {
        scope: { type: 'post', postId: context.post_id },
        reason: 'post_clearance_changed',
        footprint: { priorCommunityId: input.communityId },
      })
    }
  }
  if (appliedAction) {
    await recordModeratorAction(
      input.actorUserId,
      {
        actionType: 'approve',
        communityId: input.communityId,
        postId: context.post_id,
        reason: input.note ?? null,
        metadata: { source_key: input.sourceKey, moderation_training: true },
      },
      { query },
    )
  }
  return appliedAction
}
