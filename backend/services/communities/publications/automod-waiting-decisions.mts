import { registerPostCommitAction, write, type TransactionQuery } from '@data-stores/psql'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordModeratorAction } from '@services/moderator-actions'
import sql from 'sql-template-strings'
import type { CommunityRuleQuestion } from '@voucha/types/entities/community-moderation-classifier'
import { recordWithdrawalEffects } from './agent-moderate.mts'
import { automodFlagAssignments } from './automod-flag-assignments.mts'
import { reviewVersionSql } from './get.mts'
import { recordCommunityPublicationChange } from './publication-change.mts'
import { recordPublicationReviewChange } from './review-change.mts'

/**
 * The community moderation classifier's approval of a post waiting for one, run inside the
 * classifier run's completion transaction. It records the same review history, publication change
 * and moderator action as a moderator's approval, as automod and with the rule. It requests no new
 * classifier run: the post was just classified.
 *
 * Every condition is in the write. It approves only a post that is still waiting, in the version
 * that was checked, under a rule that still approves with the wording it matched, and never one that a
 * person has decided or escalated, that automod held, or that a platform override, rejected
 * clearance, ban, suspension or community restriction covers. As with a moderator's approval,
 * pending platform clearance does not block the decision: readers still require it.
 */
export async function approvePostForAutomodRule(
  query: TransactionQuery,
  input: {
    communityId: string
    postId: string
    contentSha256: Buffer
    reviewVersion: string
    ruleId: string
    ruleText: string
    ruleTextSha256: Buffer
    /** The question the match answered. Only a post that fits its rule is approved. */
    ruleQuestion: CommunityRuleQuestion
    moderationSystemUserId: string
  },
): Promise<boolean> {
  const { communityId, postId, ruleId, moderationSystemUserId } = input
  const { rowCount } = await write(
    sql`/* approvePostForAutomodRule */
      UPDATE community_post_reviews review
      SET reviewed_at = CURRENT_TIMESTAMP,
          reviewed_by_id = ${moderationSystemUserId},
          approved_at = CURRENT_TIMESTAMP`
      .append(automodFlagAssignments('approve', input.contentSha256, ruleId))
      .append(
        sql`
      WHERE review.community_id = ${communityId}
        AND review.post_id = ${postId}
        AND review.approved_at IS NULL
        AND review.rejected_at IS NULL
        AND review.unpublished_at IS NULL
        AND review.platform_override_at IS NULL
        AND review.escalated_at IS NULL
        AND review.automod_action IS DISTINCT FROM 'hold'
        AND EXISTS (
          SELECT 1 FROM posts post
          WHERE post.id = ${postId} AND post.deleted_at IS NULL AND post.rejected_at IS NULL
            AND post.llm_moderation_content_sha256 = ${input.contentSha256}
            AND `,
      )
      .append(reviewVersionSql('post'))
      .append(
        sql` = ${input.reviewVersion}
        )
        AND EXISTS (
          SELECT 1 FROM community_agent_prompts rule
          JOIN agent_prompts prompt ON prompt.id = rule.id AND prompt.deleted_at IS NULL
          WHERE rule.id = ${ruleId} AND rule.community_id = ${communityId}
            AND rule.automod_action = 'approve'
            AND rule.deleted_at IS NULL AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
            AND sha256(convert_to(prompt.prompt, 'UTF8')) = ${input.ruleTextSha256}
            AND ${input.ruleQuestion}::community_rule_questions = 'fits'
        )
        AND EXISTS (
          SELECT 1 FROM communities community
          WHERE community.id = ${communityId}
            AND community.archived_at IS NULL AND community.deleted_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM community_bans ban
          WHERE ban.community_id = ${communityId} AND ban.user_id = review.submitted_by_id
            AND ban.lifted_at IS NULL
            AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions suspension
          WHERE suspension.user_id = review.submitted_by_id AND suspension.lifted_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM community_restrictions restriction
          WHERE restriction.community_id = ${communityId} AND restriction.lifted_at IS NULL
            AND (restriction.expires_at IS NULL OR restriction.expires_at > CURRENT_TIMESTAMP)
        )
      `,
      ),
    { query },
  )
  if ((rowCount ?? 0) === 0) return false
  // ast-grep-ignore: no-three-sequential-awaits -- persist review history before publication capture, then record the moderator audit after both approval effects complete
  await recordPublicationReviewChange(query, {
    communityId,
    postId,
    actorUserId: moderationSystemUserId,
    action: 'approve',
  })
  await recordCommunityPublicationChange(query, communityId, postId)
  await recordModeratorAction(
    moderationSystemUserId,
    {
      actionType: 'approve',
      communityId,
      postId,
      automodRule: { id: ruleId, text: input.ruleText },
    },
    { query },
  )
  registerPostCommitAction(query, async () => {
    await enqueueRefreshTopHashtags()
  })
  return true
}

/**
 * The community moderation classifier's removal of a post waiting for approval, run inside the
 * classifier run's completion transaction. The post leaves the approval queue and stays in
 * moderation history. It needs the version that was checked, link included, and spares text a
 * person approved or reinstated, and a post that a moderator escalated or a platform override
 * covers.
 */
export async function removeWaitingPostForAutomodRule(
  query: TransactionQuery,
  input: {
    communityId: string
    postId: string
    contentSha256: Buffer
    reviewVersion: string
    ruleId: string
    ruleText: string
    moderationSystemUserId: string
  },
): Promise<boolean> {
  const { communityId, postId, moderationSystemUserId } = input
  const { rowCount } = await write(
    sql`/* removeWaitingPostForAutomodRule */
      UPDATE community_post_reviews review
      SET unpublished_at = CURRENT_TIMESTAMP,
          unpublished_by_id = ${moderationSystemUserId}`
      .append(automodFlagAssignments('unpublish', input.contentSha256, input.ruleId))
      .append(
        sql`
      WHERE review.community_id = ${communityId}
        AND review.post_id = ${postId}
        AND review.approved_at IS NULL
        AND review.rejected_at IS NULL
        AND review.unpublished_at IS NULL
        AND review.platform_override_at IS NULL
        AND review.escalated_at IS NULL
        AND review.reviewed_content_sha256 IS DISTINCT FROM ${input.contentSha256}
        AND EXISTS (
          SELECT 1 FROM posts post
          WHERE post.id = ${postId} AND post.deleted_at IS NULL
            AND post.llm_moderation_content_sha256 = ${input.contentSha256}
            AND `,
      )
      .append(reviewVersionSql('post'))
      .append(
        sql` = ${input.reviewVersion}
        )
      `,
      ),
    { query },
  )
  if ((rowCount ?? 0) === 0) return false
  await recordWithdrawalEffects(query, input, 'unpublish')
  return true
}
