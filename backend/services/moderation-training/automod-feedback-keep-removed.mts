import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import { CONFLICT } from '@modules/on-error/error-codes'
import { recordModeratorAction } from '@services/moderator-actions'
import { recordPostPublicationChange } from '@services/post-publication'
import { getAutomodFeedbackContext } from './automod-feedback-context.mts'
import {
  actionableDispositionSql,
  currentModerationVersionSql,
} from './automod-signal-conditions.mts'
import { parseAutomodActionSourceKey } from './recent-actions.mts'
import type { RecordAutomodActionFeedbackInput } from './automod-feedback-input.mts'

type AutomodFeedbackContext = NonNullable<Awaited<ReturnType<typeof getAutomodFeedbackContext>>>
type ParsedAutomodSource = NonNullable<ReturnType<typeof parseAutomodActionSourceKey>>
type FeedbackQuery = Parameters<typeof recordPostPublicationChange>[0]

export async function applyAutomodKeepRemoved(
  query: FeedbackQuery,
  input: RecordAutomodActionFeedbackInput,
  context: AutomodFeedbackContext,
  _parsed: ParsedAutomodSource,
): Promise<boolean> {
  // A community moderator must not replace a staff hold, so the label is then saved unapplied. A
  // decision committed after target_post read the post changes clearance_version, so the whole
  // request is rolled back.
  const rejectResult = await query<{
    attempted: boolean
    rejected: boolean
    staff_held: boolean
  }>(
    sql`/* recordAutomodActionFeedback:rejectInReviewPost */
        WITH target_post AS (
          SELECT id, clearance_version, llm_moderation_content_sha256
          FROM posts
          WHERE id = ${context.post_id}
            AND in_review_at IS NOT NULL
            AND clearance_is_platform_override IS FALSE
        ),
        inserted_change AS (
          INSERT INTO post_clearance_changes (
            post_id,
            change_type,
            changed_by_id,
            metadata,
            moderation_transparency_categories
          )
          SELECT
            post.id,
            'reject',
            ${input.actorUserId},
            ${JSON.stringify({ source_key: input.sourceKey, moderation_training: true })}::jsonb,
            COALESCE((
              SELECT array_agg(latest.source::text::moderation_transparency_categories ORDER BY latest.source)
              FROM post_moderation_versions version
              JOIN LATERAL (
                SELECT DISTINCT ON (source) source, disposition
                FROM post_moderation_dispositions
                WHERE version_id = version.id
                  AND source IN ('openai_omni', 'spam_detection')
                ORDER BY source, id DESC
              ) latest ON latest.disposition `
      .append(actionableDispositionSql())
      .append(sql`
              WHERE version.post_id = post.id
                AND `)
      .append(currentModerationVersionSql()).append(sql`
            ), '{}'::moderation_transparency_categories[])
          FROM target_post post
          RETURNING id, post_id, created_at, changed_by_id
        ),
        rejected_post AS (
        UPDATE posts
        SET clearance_version = posts.clearance_version + 1,
              clearance_changed_at = inserted_change.created_at,
            clearance_changed_by_id = inserted_change.changed_by_id,
            clearance_public_reason_code = NULL,
            clearance_is_platform_override = FALSE,
            approved_at = NULL,
            rejected_at = inserted_change.created_at,
            in_review_at = NULL,
            updated_by_id = ${input.actorUserId}
        FROM inserted_change, target_post
        WHERE posts.id = inserted_change.post_id
          AND posts.id = target_post.id
          AND posts.clearance_version = target_post.clearance_version
        RETURNING posts.id
        )
        SELECT inserted_change.id IS NOT NULL AS attempted,
          rejected_post.id IS NOT NULL AS rejected,
          EXISTS (
            SELECT 1 FROM posts
            WHERE id = ${context.post_id}
              AND in_review_at IS NOT NULL
              AND clearance_is_platform_override IS TRUE
          ) AS staff_held
        FROM (SELECT 1) AS request
        LEFT JOIN inserted_change ON TRUE
        LEFT JOIN rejected_post ON TRUE
      `),
  )
  const result = rejectResult.rows[0]!
  if (result.attempted) {
    if (!result.rejected) throw createCodedError(409, 'Automod action state changed', CONFLICT)
    await recordPostPublicationChange(query, {
      scope: { type: 'post', postId: context.post_id },
      reason: 'post_clearance_changed',
      footprint: { priorCommunityId: input.communityId },
    })
    await recordModeratorAction(
      input.actorUserId,
      {
        actionType: 'reject',
        communityId: input.communityId,
        postId: context.post_id,
        reason: input.note ?? null,
        metadata: { source_key: input.sourceKey, moderation_training: true },
      },
      { query },
    )
  }
  return !result.staff_held
}
