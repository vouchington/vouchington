import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import { CONFLICT } from '@modules/on-error/error-codes'
import { reviveClassifierRunRequests } from '@services/classifier-run-revival'
import { recordModeratorAction } from '@services/moderator-actions'
import { recordPostPublicationChange } from '@services/post-publication'
import { hasOtherActiveAutomodSignals } from './active-signals.mts'
import { getAutomodFeedbackContext } from './automod-feedback-context.mts'
import { notBlockedAsSexualMinorsSql, reversibleClearanceSql } from './automod-reinstate-guards.mts'
import { parseAutomodActionSourceKey } from './recent-actions.mts'
import type { RecordAutomodActionFeedbackInput } from './automod-feedback-input.mts'

type AutomodFeedbackContext = NonNullable<Awaited<ReturnType<typeof getAutomodFeedbackContext>>>
type ParsedAutomodSource = NonNullable<ReturnType<typeof parseAutomodActionSourceKey>>
type FeedbackQuery = Parameters<typeof recordPostPublicationChange>[0]

export type AutomodReinstateResult = {
  applied: boolean
  /** The reinstated post still waits for a moderator's approval, so nobody can open it yet. */
  returnedToQueue: boolean
}

export async function applyAutomodReinstate(
  query: FeedbackQuery,
  input: RecordAutomodActionFeedbackInput,
  context: AutomodFeedbackContext,
  parsed: ParsedAutomodSource,
): Promise<AutomodReinstateResult> {
  let appliedAction = true
  let returnedToQueue = false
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
    const reinstateResult = await query<{ returned_to_queue: boolean }>(
      sql`/* recordAutomodActionFeedback:reinstateCommunityPost */
          UPDATE community_post_reviews
          SET unpublished_at = NULL,
              unpublished_by_id = NULL,
              queued_at = CASE WHEN approved_at IS NULL AND rejected_at IS NULL
                THEN CURRENT_TIMESTAMP ELSE queued_at END,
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
`.append(notBlockedAsSexualMinorsSql()).append(sql`
            )
          RETURNING approved_at IS NULL AND rejected_at IS NULL AS returned_to_queue
        `),
    )
    if ((reinstateResult.rowCount ?? 0) === 0) {
      appliedAction = false
    } else {
      returnedToQueue = reinstateResult.rows[0]!.returned_to_queue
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
      root_post_id: string | null
      reinstated: boolean
      returned_to_queue: boolean
    }>(
      sql`/* recordAutomodActionFeedback:reinstatePostClearance */
          WITH target_post AS (
            SELECT id, clearance_version
            FROM posts post
            WHERE id = ${context.post_id}
`.append(reversibleClearanceSql()).append(sql`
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
          RETURNING posts.id, posts.root_post_id, posts.llm_moderation_content_sha256 AS input_sha256
          )
          SELECT reinstated_post.input_sha256, reinstated_post.root_post_id,
            reinstated_post.id IS NOT NULL AS reinstated,
            EXISTS (
              SELECT 1 FROM community_post_reviews
              WHERE community_id = ${input.communityId} AND post_id = ${context.post_id}
                AND approved_at IS NULL AND rejected_at IS NULL AND unpublished_at IS NULL
            ) AS returned_to_queue
          FROM inserted_change
          LEFT JOIN reinstated_post ON TRUE
        `),
    )
    const reinstated = reinstateResult.rows[0]
    if (!reinstated) {
      appliedAction = false
    } else {
      if (!reinstated.reinstated)
        throw createCodedError(409, 'Automod action state changed', CONFLICT)
      returnedToQueue = reinstated.returned_to_queue
      const inputSha256 = reinstated.input_sha256
      if (inputSha256)
        await reviveClassifierRunRequests(query, {
          subject: { postId: context.post_id, rssFeedItemId: null },
          inputSha256,
        })
      await recordPostPublicationChange(query, {
        scope: { type: 'post', postId: context.post_id },
        reason: 'post_clearance_changed',
        footprint: {
          priorCommunityId: input.communityId,
          priorRootId: reinstated.root_post_id ?? undefined,
        },
      })
    }
  }
  if (appliedAction) {
    await recordModeratorAction(
      input.actorUserId,
      {
        // A post back in the queue is held for approval, not approved.
        actionType: returnedToQueue ? 'hold' : 'approve',
        communityId: input.communityId,
        postId: context.post_id,
        reason: input.note ?? null,
        metadata: {
          source_key: input.sourceKey,
          moderation_training: true,
          ...(returnedToQueue && { returned_to_queue: true }),
        },
      },
      { query },
    )
  }
  return { applied: appliedAction, returnedToQueue }
}
