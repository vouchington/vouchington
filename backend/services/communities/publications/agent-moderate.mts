import { recordPublicationReviewChange } from './review-change.mts'
import { read, beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import { recordModeratorAction } from '@services/moderator-actions'
import { getModerationSystemUserId } from '@services/users/system-users'
import type { CommunityPostReview } from '../types.mts'
import { recordPostPublicationChange } from '@services/post-publication'
import { automodFlagAssignments } from './automod-flag-assignments.mts'
import { reviewVersionSql } from './get.mts'

/**
 * Three-state result for agent-driven content removal:
 * - 'removed'        — content was just removed by this call
 * - 'already-removed'— content was already removed before this call (idempotent retry safe)
 * - 'not-applicable' — no removal action taken (no review row, never approved, etc.)
 */
export type AgentRemovalResult = 'removed' | 'already-removed' | 'not-applicable'

type AutomodWithdrawalInput = {
  communityId: string
  postId: string
  contentSha256: Buffer
  ruleId: string
  moderationSystemUserId: string
}

/**
 * Agent-driven unpublish: bypasses human moderator access check.
 * Used by the AI report-judgement agent.
 */
export async function unpublishPostAsAgent(
  communityId: string,
  postId: string,
): Promise<AgentRemovalResult> {
  const publication = await getReview(communityId, postId)
  if (!publication) return 'not-applicable'
  if (publication.platform_override_at) return 'not-applicable'
  if (!publication.approved_at || publication.rejected_at) return 'not-applicable'
  if (publication.unpublished_at) return 'already-removed'

  const moderationSystemUserId = await getModerationSystemUserId()
  await using query = await beginTransaction()
  const result = await unpublishInTransaction(query, {
    communityId,
    postId,
    moderationSystemUserId,
  })
  await query.commit()
  return result
}

/**
 * The community moderation classifier's unpublish, run inside the caller's transaction (the
 * classifier run's completion transaction), which owns the commit and every post-commit effect.
 * It also records the flag on the review row, for the digest the classifier ran on, so the
 * unpublish stays attributable to automod. A post under platform override is never touched.
 *
 * It also removes a post waiting for approval, which then leaves the approval queue. There it
 * needs the version that was checked, link included, and spares text a person approved or
 * reinstated and a post a moderator escalated.
 */
export async function unpublishPostForAutomodFlag(
  query: TransactionQuery,
  input: AutomodWithdrawalInput & { reviewVersion?: string | null },
): Promise<Exclude<AgentRemovalResult, 'not-applicable'>> {
  const flagAssignments = automodFlagAssignments('unpublish', input.contentSha256, input.ruleId)
  return unpublishInTransaction(query, input, flagAssignments)
}

async function unpublishInTransaction(
  query: TransactionQuery,
  input: {
    communityId: string
    postId: string
    moderationSystemUserId: string
    contentSha256?: Buffer
    /** Set only by the classifier, the one caller that may remove a waiting post. */
    reviewVersion?: string | null
  },
  flagAssignments: SQLStatement = sql``,
): Promise<Exclude<AgentRemovalResult, 'not-applicable'>> {
  const { communityId, postId, moderationSystemUserId } = input
  const { rowCount } = await write(
    sql`/* unpublishPostAsAgent */
      UPDATE community_post_reviews
      SET unpublished_at = CURRENT_TIMESTAMP,
          unpublished_by_id = ${moderationSystemUserId}`
      .append(flagAssignments)
      .append(
        sql`
      WHERE community_id = ${communityId}
        AND post_id = ${postId}
        AND rejected_at IS NULL
        AND unpublished_at IS NULL
        AND platform_override_at IS NULL
        AND (approved_at IS NOT NULL OR (
          escalated_at IS NULL
          AND reviewed_content_sha256 IS DISTINCT FROM ${input.contentSha256 ?? null}
          AND EXISTS (
            SELECT 1 FROM posts post
            WHERE post.id = ${postId} AND `,
      )
      .append(reviewVersionSql('post'))
      .append(
        sql` = ${input.reviewVersion ?? null}
          )
        ))
        AND (${input.contentSha256 ?? null}::bytea IS NULL OR EXISTS (
          SELECT 1 FROM posts post
          WHERE post.id = ${postId} AND post.deleted_at IS NULL
            AND post.llm_moderation_content_sha256 = ${input.contentSha256 ?? null}
        ))
      `,
      ),
    { query },
  )
  if ((rowCount ?? 0) === 0) return 'already-removed'
  await recordWithdrawalEffects(query, input, 'unpublish')
  return 'removed'
}

/**
 * The community moderation classifier's hold: the published post goes back to waiting for a
 * moderator's approval, inside the caller's transaction. It applies only to the content that was
 * checked and never to text a moderator approved, so that approval stands until the content
 * changes. A post already waiting is left as it is.
 */
export async function holdPostForAutomodFlag(
  query: TransactionQuery,
  input: AutomodWithdrawalInput,
): Promise<boolean> {
  const { communityId, postId, contentSha256 } = input
  const { rowCount } = await write(
    sql`/* holdPostForAutomodFlag */
      UPDATE community_post_reviews
      SET approved_at = NULL,
          reviewed_at = NULL,
          reviewed_by_id = NULL,
          reviewed_content_sha256 = NULL`
      .append(automodFlagAssignments('hold', contentSha256, input.ruleId))
      .append(
        sql`
      WHERE community_id = ${communityId}
        AND post_id = ${postId}
        AND approved_at IS NOT NULL
        AND rejected_at IS NULL
        AND unpublished_at IS NULL
        AND platform_override_at IS NULL
        AND reviewed_content_sha256 IS DISTINCT FROM ${contentSha256}
        AND EXISTS (
          SELECT 1 FROM posts post
          WHERE post.id = ${postId} AND post.deleted_at IS NULL
            AND post.llm_moderation_content_sha256 = ${contentSha256}
        )
      `,
      ),
    { query },
  )
  if ((rowCount ?? 0) === 0) return false
  await recordWithdrawalEffects(query, input, 'hold')
  return true
}

/** What every withdrawal from a community writes with its review update, in the same transaction. */
async function recordWithdrawalEffects(
  query: TransactionQuery,
  input: { communityId: string; postId: string; moderationSystemUserId: string },
  action: 'unpublish' | 'hold',
): Promise<void> {
  const { communityId, postId, moderationSystemUserId } = input
  // ast-grep-ignore: no-three-sequential-awaits -- persist review history before publication capture, then record moderator audit after both withdrawal effects complete
  await recordPublicationReviewChange(query, {
    communityId,
    postId,
    actorUserId: moderationSystemUserId,
    action,
  })
  await recordPostPublicationChange(query, {
    scope: { type: 'post', postId },
    reason: 'community_publication_changed',
    impactedCommunityIds: [communityId],
    footprint: { priorCommunityId: communityId },
  })
  await recordModeratorAction(
    moderationSystemUserId,
    { actionType: action === 'hold' ? 'hold' : 'remove', communityId, postId },
    { query },
  )
}

async function getReview(
  communityId: string,
  postId: string,
): Promise<Pick<
  CommunityPostReview,
  'approved_at' | 'rejected_at' | 'unpublished_at' | 'platform_override_at'
> | null> {
  const { rows } = await read(
    sql`/* unpublishPostAsAgent:getReview */
    SELECT approved_at, rejected_at, unpublished_at, platform_override_at
    FROM community_post_reviews
    WHERE community_id = ${communityId}
      AND post_id = ${postId}
    LIMIT 1
    `,
  )
  return (rows[0] as CommunityPostReview) ?? null
}
